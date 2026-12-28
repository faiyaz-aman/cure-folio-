"use client";

import { useQuery } from "@tanstack/react-query";
import { Bell, Calendar, FileText, Pill } from "lucide-react";
import { useState } from "react";
import { Button, Card, PreviewStrip, SkeletonRow, StatePanel, StatusBadge, Tabs, TabsList, TabsTrigger } from "@/components/ui";
import { SYNTHETIC_TIMELINE } from "@/lib/portal/synthetic-data";
import type { PortalPreviewMode, TimelineEvent } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

function categoryIcon(category: TimelineEvent["category"]) {
  switch (category) {
    case "prescription":
      return FileText;
    case "medication":
      return Pill;
    case "reminder":
      return Bell;
    case "visit":
      return Calendar;
  }
}

export default function PatientTimelinePage() {
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const [filter, setFilter] = useState<"all" | TimelineEvent["category"]>("all");
  const supabaseReady = isSupabaseEnvConfigured();

  const query = useQuery<TimelineEvent[]>({
    queryKey: ["patient-timeline", mode, supabaseReady],
    queryFn: async () => {
      if (!supabaseReady || mode !== "synthetic") {
        return SYNTHETIC_TIMELINE;
      }
      const res = await fetch("/api/patient/timeline", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to load timeline.");
      }
      const json = (await res.json()) as { events: TimelineEvent[] };
      return json.events ?? [];
    },
  });

  const allEvents = query.data ?? [];
  const filtered =
    filter === "all"
      ? allEvents
      : allEvents.filter((item) => item.category === filter);

  return (
      <div className="space-y-6">
        <PreviewStrip mode={mode} onModeChange={setMode} />

        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
            Health timeline
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Chronological history of prescriptions, active and past medications, reminders, and upcoming visits — every entry lists source, date, author, and verification state.
          </p>
        </div>

        <Tabs
          value={filter}
          onValueChange={(v) => setFilter(v as "all" | TimelineEvent["category"])}
        >
          <TabsList aria-label="Filter timeline">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="prescription">Prescriptions</TabsTrigger>
            <TabsTrigger value="medication">Medications</TabsTrigger>
            <TabsTrigger value="reminder">Reminders</TabsTrigger>
            <TabsTrigger value="visit">Visits</TabsTrigger>
          </TabsList>
        </Tabs>

        {mode === "loading" ? (
          <div className="space-y-3" aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : mode === "error" ? (
          <StatePanel
            variant="error"
            title="Could not load timeline"
            description="Unable to reach the timeline API."
            action={
              <Button variant="secondary" size="sm" onClick={() => setMode("synthetic")}>
                Retry
              </Button>
            }
          />
        ) : mode === "empty" || filtered.length === 0 ? (
          <StatePanel
            variant="empty"
            title="No timeline events"
            description="No entries match this filter yet."
          />
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-outline">
              {filtered.map((event) => {
                const Icon = categoryIcon(event.category);
                const badge =
                  event.verificationState === "clinician_verified"
                    ? { tone: "verified" as const, label: "Clinician-verified" }
                    : event.verificationState === "patient_reported"
                      ? { tone: "patient_reported" as const, label: "Patient-reported" }
                      : event.verificationState === "scheduled"
                        ? { tone: "queued" as const, label: "Scheduled" }
                        : { tone: "neutral" as const, label: "Completed" };

                return (
                  <li
                    key={event.id}
                    className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 hover:bg-surface/60"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-accent-mint text-primary">
                        <Icon aria-hidden="true" className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[14px] font-semibold text-on-surface">
                          {event.title}
                        </p>
                        <p className="text-[13px] text-on-surface-muted">
                          {event.summary}
                        </p>
                        <p className="text-[12px] text-on-surface-muted">
                          Source: {event.sourceLabel} · Author: {event.authorLabel}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <StatusBadge tone={badge.tone} label={badge.label} />
                      <span className="tabular-nums whitespace-nowrap text-[12px] font-medium text-on-surface-muted">
                        {event.dateLabel}
                        {event.timeLabel ? ` · ${event.timeLabel}` : ""}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
  );
}
