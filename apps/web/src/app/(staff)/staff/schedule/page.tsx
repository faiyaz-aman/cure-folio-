"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ClinicScheduleView } from "@/components/schedule/ClinicScheduleView";
import { Button, PreviewStrip, SkeletonRow } from "@/components/ui";
import { SYNTHETIC_APPOINTMENTS } from "@/lib/portal/synthetic-data";
import type { AppointmentRow, PortalPreviewMode } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export default function StaffSchedulePage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const [previewRole, setPreviewRole] = useState<"clinician" | "scheduler">("clinician");
  const supabaseReady = isSupabaseEnvConfigured();

  const ctxQuery = useQuery<{ role: "clinician" | "scheduler" | "org_admin"; orgName: string } | null>({
    queryKey: ["staff-schedule-ctx", supabaseReady],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/staff/context", { cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as { role: "clinician" | "scheduler" | "org_admin"; orgName: string };
    },
  });

  const apptQuery = useQuery<AppointmentRow[]>({
    queryKey: ["staff-schedule-appts", supabaseReady],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/appointments", { cache: "no-store" });
      if (!res.ok) return [];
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
        patientName: `Patient ${a.patient_id.slice(0, 6)}`,
        clinicianName: "Clinician",
        clinicName: ctxQuery.data?.orgName ?? "Clinic",
        roomLabel: a.room_label ?? "Room TBD",
        dateLabel: "Scheduled",
        dayKey: "Thu" as const,
        timeSlot: "10:30" as const,
        timeRangeLabel: a.time_range,
        status: a.status === "cancelled" ? "cancelled" : a.status === "confirmed" ? "confirmed" : "booked",
      }));
    },
  });

  const roleView: "clinician" | "scheduler" = supabaseReady
    ? ctxQuery.data?.role === "scheduler"
      ? "scheduler"
      : "clinician"
    : previewRole;

  return (
      <div className="space-y-6">
        {!supabaseReady && <PreviewStrip mode={mode} onModeChange={setMode} />}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Clinic schedule
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Schedulers see booking data only — never prescription scans or medication history. Double-booking is blocked by PostgreSQL.
            </p>
          </div>

          {!supabaseReady && (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={previewRole === "clinician" ? "primary" : "secondary"}
                onClick={() => setPreviewRole("clinician")}
              >
                Clinician view
              </Button>
              <Button
                size="sm"
                variant={previewRole === "scheduler" ? "primary" : "secondary"}
                onClick={() => setPreviewRole("scheduler")}
              >
                Scheduler view
              </Button>
            </div>
          )}
        </div>

        {supabaseReady && apptQuery.isPending ? (
          <SkeletonRow className="h-64" />
        ) : (
          <ClinicScheduleView
            appointments={
              supabaseReady
                ? (apptQuery.data ?? [])
                : mode === "empty"
                  ? []
                  : SYNTHETIC_APPOINTMENTS
            }
            roleView={roleView}
            onChanged={() =>
              queryClient.invalidateQueries({ queryKey: ["staff-schedule-appts"] })
            }
          />
        )}
      </div>
  );
}
