"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus } from "lucide-react";
import { useState } from "react";
import { AlertBanner, Button, Card, PreviewStrip, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_APPOINTMENTS } from "@/lib/portal/synthetic-data";
import type { AppointmentRow, PortalPreviewMode } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export default function PatientAppointmentsPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const [notice, setNotice] = useState<string | null>(null);
  const supabaseReady = isSupabaseEnvConfigured();

  const query = useQuery<AppointmentRow[]>({
    queryKey: ["patient-appointments", mode, supabaseReady],
    queryFn: async () => {
      if (!supabaseReady || mode !== "synthetic") {
        return SYNTHETIC_APPOINTMENTS.filter((a) => a.patientId === "pat-alex");
      }
      const res = await fetch("/api/appointments", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to load appointments.");
      }
      const json = (await res.json()) as {
        appointments: Array<{
          id: string;
          patient_id: string;
          room_label: string | null;
          time_range: string;
          status: string;
        }>;
      };
      return (json.appointments ?? []).map((a) => ({
        id: a.id,
        patientId: a.patient_id,
        patientName: "You",
        clinicianName: "Assigned clinician",
        clinicName: "Clinic",
        roomLabel: a.room_label ?? "Room TBD",
        dateLabel: "Scheduled",
        dayKey: "Thu" as const,
        timeSlot: "10:30" as const,
        timeRangeLabel: a.time_range,
        status: a.status === "cancelled" ? "cancelled" : a.status === "confirmed" ? "confirmed" : "booked",
      }));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/appointments/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Cancel failed.");
      }
    },
    onSuccess: () => {
      setNotice("Appointment cancelled and pending reminders superseded.");
      queryClient.invalidateQueries({ queryKey: ["patient-appointments"] });
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : "Cancel failed."),
  });

  const myVisits = query.data ?? [];

  return (
      <div className="space-y-6">
        <PreviewStrip mode={mode} onModeChange={setMode} />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Appointments
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Double-booking is prevented by a PostgreSQL exclusion constraint (<code className="rounded bg-surface-muted px-1 py-0.5 text-[12px]">EXCLUDE USING gist</code>) in Phase 3/6.
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() =>
              setNotice(
                "Appointment booking API connects in Phase 6. Concurrent conflicts return HTTP 409 (SQLSTATE 23P01).",
              )
            }
          >
            <CalendarPlus aria-hidden="true" className="h-4 w-4" />
            <span>Book appointment</span>
          </Button>
        </div>

        {notice && (
          <AlertBanner tone="info" title="Booking status (preview)" description={notice} />
        )}

        {mode === "loading" ? (
          <div className="space-y-3" aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : mode === "error" ? (
          <StatePanel
            variant="error"
            title="Could not load appointments"
            description="Retry once connected."
            action={
              <Button variant="secondary" size="sm" onClick={() => setMode("synthetic")}>
                Retry
              </Button>
            }
          />
        ) : mode === "empty" ? (
          <StatePanel
            variant="empty"
            title="No upcoming visits"
            description="Booked clinic visits will appear here."
          />
        ) : (
          <Card className="divide-y divide-outline">
            {myVisits.map((appt) => (
              <div
                key={appt.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="space-y-0.5">
                  <p className="text-[15px] font-semibold text-on-surface">
                    {appt.clinicianName} · {appt.clinicName}
                  </p>
                  <p className="tabular-nums text-[13px] text-on-surface-muted">
                    {appt.dateLabel} · {appt.timeRangeLabel} · {appt.roomLabel}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <StatusBadge tone="verified" label="Confirmed" />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setNotice(
                        "Rescheduling supersedes any pending appointment reminders inside the same DB transaction (Phase 6).",
                      )
                    }
                  >
                    Reschedule
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={cancelMutation.isPending}
                    onClick={() => {
                      if (supabaseReady) {
                        cancelMutation.mutate(appt.id);
                      } else {
                        setNotice("Configure Supabase env vars to cancel live appointments.");
                      }
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>
  );
}
