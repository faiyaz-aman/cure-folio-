"use client";

import { useEffect } from "react";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

const SEEN_KEY = "carefolio_notified_reminders_v1";

function getSeenIds(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function markSeen(id: string) {
  try {
    const seen = getSeenIds();
    seen.add(id);
    const trimmed = Array.from(seen).slice(-100);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota issues
  }
}

export async function showWebNotification(title: string, body: string, tag?: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      if (reg) {
        await reg.showNotification(title, { body, tag: tag ?? "carefolio-reminder" });
        return;
      }
    }
    new Notification(title, { body, tag: tag ?? "carefolio-reminder" });
  } catch {
    // Fallback to Notification constructor if service worker registration is unavailable
    try {
      new Notification(title, { body, tag: tag ?? "carefolio-reminder" });
    } catch {
      // ignore in restricted environments
    }
  }
}

/**
 * Registers the zero-cache service worker and polls due reminders every 30s
 * while the patient portal is open, firing native Web Notifications.
 */
export function ReminderNotificationPoller() {
  const supabaseReady = isSupabaseEnvConfigured();

  useEffect(() => {
    if (!supabaseReady || typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => null);
    }

    let cancelled = false;

    const checkDue = async () => {
      if (cancelled) return;
      if (!("Notification" in window) || Notification.permission !== "granted") {
        return;
      }
      try {
        const res = await fetch("/api/patient/reminders/due", { method: "POST" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          reminders?: Array<{ id: string; title: string; body: string }>;
        };
        const seen = getSeenIds();
        for (const r of data.reminders ?? []) {
          if (seen.has(r.id)) continue;
          markSeen(r.id);
          await showWebNotification(r.title, r.body, `reminder-${r.id}`);
        }
      } catch {
        // ignore transient network errors
      }
    };

    void checkDue();
    const timer = window.setInterval(() => {
      void checkDue();
    }, 30_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [supabaseReady]);

  return null;
}
