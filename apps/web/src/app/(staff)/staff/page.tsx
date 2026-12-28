"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { StaffPreviewRole } from "@/components/layout/StaffShell";
import { ClinicScheduleView } from "@/components/schedule/ClinicScheduleView";
import { ReviewQueueTable } from "@/components/staff/ReviewQueueTable";
import { Button, Card, PreviewStrip, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import {
  SYNTHETIC_APPOINTMENTS,
  SYNTHETIC_PRESCRIPTIONS,
} from "@/lib/portal/synthetic-data";
import type {
  AppointmentRow,
  PortalPreviewMode,
  PrescriptionListItem,
} from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

interface StaffContextResponse {
  userId: string;
  role: StaffPreviewRole;
  orgId: string;
  orgName: string;
}

export default function StaffHomePage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const [previewRole, setPreviewRole] = useState<StaffPreviewRole>("clinician");
  const supabaseReady = isSupabaseEnvConfigured();

  const ctxQuery = useQuery<StaffContextResponse | null>({
    queryKey: ["staff-context", supabaseReady],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/staff/context", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) throw new Error("FORBIDDEN");
      if (!res.ok) throw new Error("Failed to load staff context.");
      return (await res.json()) as StaffContextResponse;
    },
  });

  const activeRole = supabaseReady
    ? (ctxQuery.data?.role ?? "clinician")
    : previewRole;

  const rxQuery = useQuery<PrescriptionListItem[]>({
    queryKey: ["staff-home-rx", supabaseReady],
    enabled: supabaseReady && activeRole !== "scheduler",
    queryFn: async () => {
      const res = await fetch("/api/prescriptions", { cache: "no-store" });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        prescriptions: Array<{
          id: string;
          reference_code: string | null;
          scan_type: string | null;
          status: PrescriptionListItem["status"];
          source_type: PrescriptionListItem["sourceType"];
          verification_state: PrescriptionListItem["verificationState"];
          created_at: string;
        }>;
      };
      return (json.prescriptions ?? []).map((p) => ({
        id: p.id,
        referenceCode: p.reference_code ?? `Rx ${p.id.slice(0, 6)}`,
        patientName: "Authorized patient",
        medicationSummary: "Scanned prescription",
        scanType: p.scan_type === "handwritten" ? "Handwritten" : "Printed",
        status: p.status,
        flaggedCount: p.status === "needs_review" ? 1 : 0,
        uploadedAtLabel: new Date(p.created_at).toLocaleDateString("en-US", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        sourceType: p.source_type,
        verificationState: p.verification_state,
        orgName: ctxQuery.data?.orgName ?? "Clinic",
      }));
    },
  });

  const apptQuery = useQuery<AppointmentRow[]>({
    queryKey: ["staff-home-appts", supabaseReady],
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

  if (supabaseReady && ctxQuery.isPending) {
    return (
        <div className="space-y-3" aria-busy="true">
          <SkeletonRow />
          <SkeletonRow />
        </div>
    );
  }

  if (supabaseReady && ctxQuery.isError) {
    return (
        <StatePanel
          variant="denied"
          title="Staff membership required"
          description="Sign in with a clinician, scheduler, or org admin account to access the clinic portal."
        />
    );
  }

  const rxRows = supabaseReady
    ? (rxQuery.data ?? [])
    : SYNTHETIC_PRESCRIPTIONS.slice(0, 4);
  const appts = supabaseReady ? (apptQuery.data ?? []) : SYNTHETIC_APPOINTMENTS;

  return (
      <div className="space-y-6">
        {!supabaseReady && (
          <PreviewStrip
            mode={mode}
            onModeChange={setMode}
            note="Staff Portal UI preview — toggle Clinician vs Scheduler to inspect role isolation."
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Clinic portal · {ctxQuery.data?.orgName ?? "Linden Community Clinic"}
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Leads with compact Review queue and Schedule tables scoped to organization and role.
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

        {/* Scheduler NEVER sees Review queue */}
        {activeRole !== "scheduler" && <ReviewQueueTable rows={rxRows} compact />}

        {activeRole === "scheduler" ? (
          <ClinicScheduleView
            appointments={appts}
            roleView="scheduler"
            onChanged={() =>
              queryClient.invalidateQueries({ queryKey: ["staff-home-appts"] })
            }
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-outline px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-on-surface">
                Schedule (compact table)
              </h2>
              <StatusBadge tone="verified" label="Clinician access" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline bg-surface-muted">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Time
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Patient
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Room
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {appts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-[13px] text-on-surface-muted">
                        No appointments scheduled yet.
                      </td>
                    </tr>
                  ) : (
                    appts.map((appt) => (
                      <tr key={appt.id} className="hover:bg-surface/60">
                        <td className="tabular-nums px-4 py-3 text-[13px] font-medium text-on-surface whitespace-nowrap">
                          {appt.dateLabel} · {appt.timeRangeLabel}
                        </td>
                        <td className="px-4 py-3 text-[13px] text-on-surface">
                          {appt.patientName}
                        </td>
                        <td className="px-4 py-3 text-[13px] text-on-surface-muted">
                          {appt.roomLabel}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={appt.status === "confirmed" ? "verified" : "queued"}
                            label={appt.status === "confirmed" ? "Confirmed" : appt.status}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
  );
}
