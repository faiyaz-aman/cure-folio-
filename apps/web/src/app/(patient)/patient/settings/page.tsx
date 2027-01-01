"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, Clock } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  playReminderChime,
  showWebNotification,
  unlockReminderAudio,
} from "@/components/reminders/ReminderNotificationPoller";
import { WhatsAppConnectCard } from "@/components/settings/WhatsAppConnectCard";
import { Button, Card } from "@/components/ui";
import {
  enableWebPush,
  getBrowserNotificationPermission,
  isWebPushEnabledInThisBrowser,
} from "@/lib/push/client";
import {
  DEFAULT_REMINDER_PREFERENCES,
  type ReminderPreferences,
} from "@/lib/reminders/frequency";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

const TIMEZONES = [
  "Asia/Kolkata",
  "America/Los_Angeles",
  "America/New_York",
  "America/Chicago",
  "Europe/London",
  "UTC",
];

const TIME_SLOTS: Array<{ key: keyof ReminderPreferences; label: string; hint: string }> = [
  { key: "morning", label: "Morning dose", hint: "Used for once-daily & morning shorthand (1-0-0)" },
  { key: "afternoon", label: "Afternoon dose", hint: "Used for three-times-daily & midday shorthand (0-1-0)" },
  { key: "evening", label: "Evening dose", hint: "Used for twice/three-times-daily & evening shorthand (0-0-1)" },
  { key: "bedtime", label: "Bedtime dose", hint: "Used for at-bedtime / HS & four-times-daily schedules" },
];

const emptySubscribe = () => () => {};

export default function PatientSettingsPage() {
  const supabaseReady = isSupabaseEnvConfigured();
  const queryClient = useQueryClient();
  const [timezoneOverride, setTimezoneOverride] = useState<string | null>(null);
  const [prefsOverride, setPrefsOverride] = useState<ReminderPreferences | null>(null);
  const [permissionOverride, setPermissionOverride] = useState<
    NotificationPermission | "unsupported" | null
  >(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<string | null>(null);

  const detectedPermission = useSyncExternalStore(
    emptySubscribe,
    getBrowserNotificationPermission,
    () => "default" as const,
  );
  const permission = permissionOverride ?? detectedPermission;

  // Keep permission + Web Push subscription state in sync when returning to
  // this tab or navigating back to the page.
  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      setPermissionOverride(getBrowserNotificationPermission());
      const enabled = supabaseReady
        ? await isWebPushEnabledInThisBrowser().catch(() => false)
        : false;
      if (!cancelled) setPushSubscribed(enabled);
    };
    void sync();
    const onFocus = () => void sync();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [supabaseReady]);

  const profileQuery = useQuery({
    queryKey: ["patient-settings"],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/patient/settings");
      if (!res.ok) throw new Error("Failed to load settings");
      return (await res.json()) as {
        timezone: string;
        fullName: string;
        reminderPreferences?: ReminderPreferences;
      };
    },
  });

  const timezone = timezoneOverride ?? profileQuery.data?.timezone ?? "Asia/Kolkata";
  const prefs =
    prefsOverride ??
    profileQuery.data?.reminderPreferences ??
    DEFAULT_REMINDER_PREFERENCES;

  const saveMutation = useMutation({
    mutationFn: async (payload: {
      timezone: string;
      reminderPreferences: ReminderPreferences;
    }) => {
      const res = await fetch("/api/patient/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to update settings.");
      }
      return (await res.json()) as { updatedSchedules?: number };
    },
    onSuccess: (data) => {
      const extra =
        data.updatedSchedules && data.updatedSchedules > 0
          ? ` Updated ${data.updatedSchedules} active medication schedule(s).`
          : "";
      setSavedMsg(`Saved timezone (${timezone}) and reminder times.${extra}`);
      // Cached overview data would otherwise keep showing old reminder times.
      void queryClient.invalidateQueries({ queryKey: ["patient-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["patient-settings"] });
      void queryClient.invalidateQueries({
        queryKey: ["patient-reminders-deliveries"],
      });
      void queryClient.invalidateQueries({ queryKey: ["patient-timeline"] });
    },
    onError: (err: Error) => setSavedMsg(err.message),
  });

  const handleEnableNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermissionOverride("unsupported");
      return;
    }
    unlockReminderAudio();

    if (supabaseReady) {
      try {
        await enableWebPush();
        setPushSubscribed(true);
        setPermissionOverride(getBrowserNotificationPermission());
      } catch (err) {
        setPermissionOverride(getBrowserNotificationPermission());
        setPushSubscribed(
          await isWebPushEnabledInThisBrowser().catch(() => false),
        );
        setSavedMsg(
          err instanceof Error
            ? err.message
            : "Could not enable Web Push notifications.",
        );
        return;
      }
    } else {
      const result = await Notification.requestPermission();
      setPermissionOverride(result);
      if (result !== "granted") return;
    }

    playReminderChime();
    const shown = await showWebNotification(
      "Carefolio notifications enabled",
      "You will receive Web Notifications when your medication doses are due.",
      "carefolio-enabled",
    );
    setTestStatus(
      shown
        ? "A test notification was sent. If no Windows popup appears, allow Chrome/Edge in Windows Settings → System → Notifications."
        : "Browser notification permission is granted, but the browser did not display the notification.",
    );
  };

  const handleTestNotification = async () => {
    unlockReminderAudio();
    setTestStatus(null);
    if (getBrowserNotificationPermission() !== "granted") {
      await handleEnableNotifications();
    }
    if (getBrowserNotificationPermission() !== "granted") {
      setTestStatus(
        "Notifications are not allowed for this site yet. Grant permission in the browser to receive Windows popups.",
      );
      return;
    }
    playReminderChime();
    const shown = await showWebNotification(
      "Test medication reminder",
      "Amoxicillin 500 mg — Take 1 capsule (sample alert)",
      "carefolio-test",
    );
    setTestStatus(
      shown
        ? "Test notification sent. If you heard the chime but no Windows popup appeared, check Windows Settings → System → Notifications (Chrome/Edge) and turn off Focus Assist / Do Not Disturb."
        : "The browser rejected the notification. Check that notifications are allowed for this site and for Windows.",
    );
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold leading-[30px] text-on-surface">
          Settings
        </h1>
        <p className="mt-1 text-[14px] text-on-surface-muted">
          Manage your time zone, daily medication reminder times, Web Notifications, and WhatsApp connection.
        </p>
      </div>

      {/* Timezone & Daily Reminder Times */}
      <Card className="space-y-5 p-5">
        <div className="space-y-2">
          <label
            htmlFor="tz-select"
            className="block text-[14px] font-semibold text-on-surface"
          >
            Time zone (IANA)
          </label>
          <p className="text-[12px] text-on-surface-muted">
            Reminder schedules use your IANA time zone so doses fire at the right local wall-clock time.
          </p>
          <select
            id="tz-select"
            value={timezone}
            onChange={(e) => setTimezoneOverride(e.target.value)}
            className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div className="border-t border-outline pt-4 space-y-3">
          <div className="flex items-center gap-2">
            <Clock aria-hidden="true" className="h-4 w-4 text-primary" />
            <h2 className="text-[14px] font-semibold text-on-surface">
              Default daily reminder times
            </h2>
          </div>
          <p className="text-[12px] text-on-surface-muted">
            Saving new times automatically updates your active medication schedules.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {TIME_SLOTS.map((slot) => (
              <div
                key={slot.key}
                className="rounded-[10px] border border-outline bg-surface p-3 space-y-1.5"
              >
                <label
                  htmlFor={`slot-${slot.key}`}
                  className="block text-[13px] font-semibold text-on-surface"
                >
                  {slot.label}
                </label>
                <input
                  id={`slot-${slot.key}`}
                  type="time"
                  value={prefs[slot.key]}
                  onChange={(e) =>
                    setPrefsOverride({ ...prefs, [slot.key]: e.target.value })
                  }
                  className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[14px] tabular-nums text-on-surface"
                />
                <p className="text-[11px] text-on-surface-muted">{slot.hint}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            disabled={saveMutation.isPending}
            onClick={() => {
              if (!supabaseReady) {
                setSavedMsg("Preview mode: configure Supabase env to persist settings.");
                return;
              }
              saveMutation.mutate({ timezone, reminderPreferences: prefs });
            }}
          >
            {saveMutation.isPending ? "Saving…" : "Save reminder settings"}
          </Button>
          {savedMsg && (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-on-surface">
              <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-primary" />
              {savedMsg}
            </span>
          )}
        </div>
      </Card>

      {/* Web Notifications */}
      <Card className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Bell aria-hidden="true" className="h-4 w-4 text-primary" />
          <h2 className="text-[14px] font-semibold text-on-surface">
            Web Notifications
          </h2>
        </div>
        <p className="text-[13px] text-on-surface-muted">
          Receive browser notifications when your scheduled medication doses are due.
          Current browser permission:{" "}
          <span className="font-semibold text-on-surface">{permission}</span>.
          {supabaseReady && (
            <>
              {" "}
              Web Push subscription:{" "}
              <span className="font-semibold text-on-surface">
                {pushSubscribed ? "active" : "not active"}
              </span>
              .
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {permission !== "unsupported" &&
            (permission !== "granted" || (supabaseReady && !pushSubscribed)) && (
              <Button
                variant="primary"
                onClick={() => void handleEnableNotifications()}
              >
                Enable Web Notifications
              </Button>
            )}
          <Button variant="secondary" onClick={() => void handleTestNotification()}>
            Send test notification
          </Button>
        </div>
        {testStatus && (
          <p className="rounded-[8px] border border-outline bg-surface px-3 py-2 text-[12px] leading-5 text-on-surface">
            {testStatus}
          </p>
        )}
        <p className="text-[12px] text-on-surface-muted">
          If no Windows notification appears, check Windows Settings → System →
          Notifications (and Focus Assist / Do Not Disturb) plus Chrome/Edge site
          permissions. Due reminders also appear as an in-app banner whenever
          Carefolio is open.
        </p>
      </Card>

      {/* WhatsApp */}
      <WhatsAppConnectCard />
    </div>
  );
}
