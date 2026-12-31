"use client";

import { useQueryClient } from "@tanstack/react-query";
import { BellRing, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui";
import {
  enableWebPush,
  getBrowserNotificationPermission,
  isPushSupported,
} from "@/lib/push/client";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

const SEEN_KEY = "carefolio_notified_reminders_v3";

interface DueReminder {
  id: string;
  title: string;
  body: string;
  dueAt: string;
  webPushDelivered?: boolean;
}

type PermissionState = NotificationPermission | "unsupported";

const emptySubscribe = () => () => {};

function getSeenIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function markSeen(id: string) {
  if (typeof window === "undefined") return;
  try {
    const seen = getSeenIds();
    seen.add(id);
    const trimmed = Array.from(seen).slice(-200);
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota issues
  }
}

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext) {
    try {
      sharedAudioContext = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

/**
 * Must be called from a user gesture (click/keypress) so the browser allows
 * reminder chimes to play later without a gesture.
 */
export function unlockReminderAudio() {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => null);
  }
  // Play a near-silent tick to fully unlock audio on Safari/Chrome.
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.02);
  } catch {
    // ignore
  }
}

/** Installs one-time listeners that unlock audio on the first user gesture. */
export function installReminderAudioUnlock(): () => void {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    unlockReminderAudio();
    cleanup();
  };
  const cleanup = () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
    window.removeEventListener("touchstart", unlock);
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
  window.addEventListener("touchstart", unlock, { passive: true });
  return cleanup;
}

function playChimeWithWebAudio() {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => null);
    }
    const now = ctx.currentTime;
    [659.25, 987.77, 1318.51].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.18);
      gain.gain.setValueAtTime(0.001, now + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.22, now + i * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.18 + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.18);
      osc.stop(now + i * 0.18 + 0.42);
    });
  } catch {
    // ignore if browser blocks autoplay audio
  }
}

/**
 * Plays the reminder chime. Uses an audio element (which works once the user
 * has interacted with the page) and falls back to synthesized WebAudio.
 */
export function playReminderChime() {
  if (typeof window === "undefined") return;
  try {
    const audio = new Audio("/reminder-chime.wav");
    audio.preload = "auto";
    audio.volume = 1;
    const played = audio.play();
    if (played && typeof played.catch === "function") {
      played.catch(() => playChimeWithWebAudio());
    }
  } catch {
    playChimeWithWebAudio();
  }
}

/**
 * Shows a browser notification via the service worker when available, falling
 * back to the Notification constructor. Returns true if a notification was
 * accepted by the browser.
 */
export async function showWebNotification(
  title: string,
  body: string,
  tag?: string,
): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  const notificationTag = tag ?? "carefolio-reminder";
  const options: NotificationOptions = {
    body,
    tag: notificationTag,
    data: { url: "/patient/reminders" },
    icon: "/notification-icon.png",
    badge: "/notification-icon.png",
  };

  try {
    if ("serviceWorker" in navigator) {
      // Register idempotently and wait briefly for an active worker so the
      // Notification API has a ready registration to display the toast.
      let reg = await navigator.serviceWorker
        .register("/sw.js")
        .catch(() => undefined);
      if (!reg) {
        reg = await navigator.serviceWorker
          .getRegistration()
          .catch(() => undefined);
      }
      if (reg) {
        const swOptions: NotificationOptions & {
          renotify?: boolean;
          silent?: boolean;
        } = {
          ...options,
          renotify: true,
          requireInteraction: true,
          silent: false,
        };
        await reg.showNotification(title, swOptions);
        return true;
      }
    }
  } catch {
    // Fall back to the Notification constructor below.
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Registers the zero-cache service worker, polls for due reminders while the
 * patient portal is open, shows an always-visible in-app reminder banner with a
 * chime, and fires native Windows/browser notifications when permitted.
 */
export function ReminderNotificationPoller() {
  const supabaseReady = isSupabaseEnvConfigured();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [inAppReminders, setInAppReminders] = useState<DueReminder[]>([]);
  const [permissionOverride, setPermissionOverride] =
    useState<PermissionState | null>(null);
  const [enabling, setEnabling] = useState(false);

  const detectedPermission = useSyncExternalStore(
    emptySubscribe,
    getBrowserNotificationPermission,
    () => "default" as const,
  );
  const permission = permissionOverride ?? detectedPermission;

  useEffect(() => {
    if (!supabaseReady || typeof window === "undefined") return;

    const cleanupAudioUnlock = installReminderAudioUnlock();

    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => null);
    }

    let cancelled = false;
    let inFlight = false;

    const checkDue = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch("/api/patient/reminders/due", {
          method: "POST",
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { reminders?: DueReminder[] };
        const reminders = data.reminders ?? [];
        const seen = getSeenIds();
        const fresh = reminders.filter((r) => r.id && !seen.has(r.id));
        if (fresh.length === 0) return;

        for (const r of fresh) markSeen(r.id);

        setInAppReminders((prev) => {
          const existing = new Set(prev.map((item) => item.id));
          return [...prev, ...fresh.filter((item) => !existing.has(item.id))];
        });

        // Audible alert for every fresh reminder, even if OS/Browser
        // notification permission is not granted.
        playReminderChime();

        // Keep the dashboard/reminders pages in sync without a manual reload.
        void queryClient.invalidateQueries({ queryKey: ["patient-overview"] });
        void queryClient.invalidateQueries({
          queryKey: ["patient-reminders-deliveries"],
        });
        void queryClient.invalidateQueries({ queryKey: ["patient-timeline"] });

        if ("Notification" in window && Notification.permission === "granted") {
          for (const r of fresh) {
            await showWebNotification(r.title, r.body, `reminder-${r.id}`);
          }
        }
      } catch {
        // ignore transient network errors
      } finally {
        inFlight = false;
      }
    };

    void checkDue();
    const timer = window.setInterval(() => {
      void checkDue();
    }, 15_000);

    const onFocus = () => {
      setPermissionOverride(getBrowserNotificationPermission());
      void checkDue();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        setPermissionOverride(getBrowserNotificationPermission());
        void checkDue();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      cleanupAudioUnlock();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [supabaseReady, queryClient]);

  const dismiss = (id: string) => {
    setInAppReminders((prev) => prev.filter((r) => r.id !== id));
  };

  const enableDesktopNotifications = async () => {
    setEnabling(true);
    unlockReminderAudio();
    try {
      if (isPushSupported()) {
        await enableWebPush();
      } else if ("Notification" in window) {
        await Notification.requestPermission();
      }
    } catch {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission().catch(() => "default" as const);
      }
    } finally {
      const next = getBrowserNotificationPermission();
      setPermissionOverride(next);
      setEnabling(false);
      if (next === "granted") {
        playReminderChime();
        await showWebNotification(
          "Windows notifications enabled",
          "Carefolio will now show a Windows popup when a medication dose is due.",
          "carefolio-enabled",
        );
      }
    }
  };

  if (inAppReminders.length === 0) return null;

  const notificationsBlocked = permission !== "granted";

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6">
      {inAppReminders.map((reminder) => (
        <div
          key={reminder.id}
          role="alert"
          aria-live="assertive"
          className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-[12px] border border-primary/30 bg-surface-card p-4 shadow-xl"
        >
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <BellRing aria-hidden="true" className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold leading-5 text-on-surface">
              {reminder.title}
            </p>
            <p className="mt-0.5 text-[13px] leading-5 text-on-surface-muted">
              {reminder.body}
            </p>
            {notificationsBlocked && (
              <div className="mt-2 rounded-[8px] border border-warning-outline bg-warning-container px-2.5 py-2 text-[12px] leading-4 text-on-warning-container">
                <p>
                  Windows popups are not enabled in this browser. Enable them to
                  get a popup in the lower-right corner next time.
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-1.5"
                  disabled={enabling}
                  onClick={() => void enableDesktopNotifications()}
                >
                  {enabling ? "Enabling…" : "Enable Windows popups"}
                </Button>
              </div>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => {
                  dismiss(reminder.id);
                  router.push("/patient/reminders");
                }}
              >
                Open reminders
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => dismiss(reminder.id)}
                aria-label="Dismiss reminder"
              >
                Dismiss
              </Button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dismiss(reminder.id)}
            aria-label="Close reminder"
            className="rounded-[6px] p-1 text-on-surface-muted transition-colors hover:bg-surface-muted hover:text-on-surface"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
