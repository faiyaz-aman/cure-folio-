"use client";

import { useQueryClient } from "@tanstack/react-query";
import { BellRing, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

const SEEN_KEY = "carefolio_notified_reminders_v2";

interface DueReminder {
  id: string;
  title: string;
  body: string;
  dueAt: string;
  webPushDelivered?: boolean;
}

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

/**
 * Shows a browser notification via the service worker when available, falling
 * back to the Notification constructor. Returns true if a notification was
 * accepted by the browser.
 */
function playReminderChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.36);
    });
  } catch {
    // ignore if browser blocks autoplay audio before user gesture
  }
}

export async function showWebNotification(
  title: string,
  body: string,
  tag?: string,
): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  playReminderChime();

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
      let reg = await navigator.serviceWorker
        .getRegistration()
        .catch(() => undefined);
      if (!reg) {
        await navigator.serviceWorker.register("/sw.js").catch(() => null);
        reg = await navigator.serviceWorker
          .getRegistration()
          .catch(() => undefined);
      }
      if (reg) {
        const swOptions: NotificationOptions & { renotify?: boolean } = {
          ...options,
          renotify: true,
          requireInteraction: true,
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
 * patient portal is open, shows an always-visible in-app reminder banner, and
 * fires native Web Notifications when browser permission is granted.
 */
export function ReminderNotificationPoller() {
  const supabaseReady = isSupabaseEnvConfigured();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [inAppReminders, setInAppReminders] = useState<DueReminder[]>([]);

  useEffect(() => {
    if (!supabaseReady || typeof window === "undefined") return;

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

    const onFocus = () => void checkDue();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkDue();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [supabaseReady, queryClient]);

  const dismiss = (id: string) => {
    setInAppReminders((prev) => prev.filter((r) => r.id !== id));
  };

  if (inAppReminders.length === 0) return null;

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
