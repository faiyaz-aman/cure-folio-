"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Card, LiveRegion, StatusBadge } from "@/components/ui";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

const TIMEZONES = [
  "America/Los_Angeles",
  "America/New_York",
  "America/Chicago",
  "Europe/London",
  "Asia/Kolkata",
  "UTC",
];

export default function PatientSettingsPage() {
  const supabaseReady = isSupabaseEnvConfigured();
  const [timeZoneOverride, setTimeZoneOverride] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const profileQuery = useQuery<{ timezone: string }>({
    queryKey: ["patient-settings", supabaseReady],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/patient/settings", { cache: "no-store" });
      if (!res.ok) return { timezone: "America/Los_Angeles" };
      return (await res.json()) as { timezone: string };
    },
  });

  const timeZone = timeZoneOverride ?? profileQuery.data?.timezone ?? "America/Los_Angeles";

  const saveMutation = useMutation({
    mutationFn: async (tz: string) => {
      const res = await fetch("/api/patient/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: tz }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Could not save time zone.");
      }
      return res.json();
    },
    onSuccess: () => setAnnouncement("Time zone saved to your profile."),
    onError: (err) =>
      setAnnouncement(err instanceof Error ? err.message : "Failed to save."),
  });

  return (
    <>
      <LiveRegion message={announcement} />

      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
            Settings
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Configure time zone and notification preferences (saved to Supabase profile in Phase 3).
          </p>
        </div>

        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between border-b border-outline pb-3">
            <h2 className="text-[15px] font-semibold text-on-surface">
              Time zone (IANA)
            </h2>
            <StatusBadge
              tone={supabaseReady ? "verified" : "neutral"}
              label={supabaseReady ? "Live profile" : "Preview only"}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tz-select" className="block text-[13px] font-medium text-on-surface">
              Preferred reminder time zone
            </label>
            <select
              id="tz-select"
              value={timeZone}
              onChange={(e) => {
                setTimeZoneOverride(e.target.value);
                setAnnouncement(`Selected time zone ${e.target.value}.`);
              }}
              className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            <p className="text-[12px] text-on-surface-muted">
              Used for DST-safe reminder expansion and displaying schedule timestamps.
            </p>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-on-surface-muted">{announcement}</span>
            <Button
              size="sm"
              variant="primary"
              disabled={saveMutation.isPending}
              onClick={() => {
                if (supabaseReady) {
                  saveMutation.mutate(timeZone);
                } else {
                  setAnnouncement("Configure Supabase env vars to persist settings.");
                }
              }}
            >
              {saveMutation.isPending ? "Saving…" : "Save preference"}
            </Button>
          </div>
        </Card>

        <Card className="space-y-2 p-5">
          <h2 className="text-[15px] font-semibold text-on-surface">
            About Carefolio
          </h2>
          <p className="text-[14px] leading-[20px] text-on-surface-muted">
            Built with free, open-source software (Next.js, PostgreSQL, OpenCV, PaddleOCR PP-OCRv5 on CPU) — zero hosted LLMs, paid OCR APIs, GPUs, Celery, RabbitMQ, or Redis.
          </p>
          <p className="text-[12px] text-on-surface-muted">
            English-language synthetic demo data only. No clinical validation or regulatory compliance is claimed.
          </p>
        </Card>
      </div>
    </>
  );
}
