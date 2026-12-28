"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { Card, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_TIMELINE } from "@/lib/portal/synthetic-data";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

interface StaffPatientDetailResponse {
  patient: { id: string; display_name: string };
  medications: Array<{
    id: string;
    medication_name: string | null;
    strength_value: string | null;
    strength_unit: string | null;
    frequency: string | null;
    source_type: string;
    verification_state: string;
    created_at: string;
  }>;
  prescriptions: Array<{
    id: string;
    reference_code: string | null;
    status: string;
    created_at: string;
  }>;
}

export default function StaffPatientDetailPage() {
  const params = useParams<{ id: string }>();
  const supabaseReady = isSupabaseEnvConfigured();
  const isSynthetic = params.id.startsWith("pat-");

  const query = useQuery<StaffPatientDetailResponse>({
    queryKey: ["staff-patient-detail", params.id, supabaseReady],
    enabled: supabaseReady && !isSynthetic,
    queryFn: async () => {
      const res = await fetch(`/api/staff/patients/${params.id}`, {
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) throw new Error("FORBIDDEN");
      if (!res.ok) throw new Error("Failed to load patient record.");
      return (await res.json()) as StaffPatientDetailResponse;
    },
  });

  if (supabaseReady && !isSynthetic) {
    if (query.isPending) {
      return (
          <SkeletonRow className="h-48" />
      );
    }
    if (query.isError) {
      return (
          <StatePanel
            variant="denied"
            title="Access restricted"
            description="Only an authorized clinician with an active clinical grant can view this patient's medications and scans."
          />
      );
    }
    const data = query.data;
    return (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-[20px] font-semibold text-on-surface">
              {data?.patient.display_name}
            </h1>
            <StatusBadge tone="verified" label="Authorized access" />
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-outline bg-surface-muted px-5 py-3">
              <h2 className="text-[14px] font-semibold text-on-surface">
                Medications
              </h2>
            </div>
            <ul className="divide-y divide-outline">
              {(data?.medications ?? []).length === 0 ? (
                <li className="px-5 py-6 text-center text-[13px] text-on-surface-muted">
                  No medications recorded yet.
                </li>
              ) : (
                data!.medications.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="text-[14px] font-semibold text-on-surface">
                        {m.medication_name || "Medication"} {m.strength_value} {m.strength_unit}
                      </p>
                      <p className="text-[13px] text-on-surface-muted">
                        {m.frequency || "Unconfirmed"} · Source: {m.source_type}
                      </p>
                    </div>
                    <StatusBadge
                      tone={m.verification_state === "clinician_verified" ? "verified" : "patient_reported"}
                      label={m.verification_state === "clinician_verified" ? "Clinician-verified" : "Unverified"}
                    />
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>
    );
  }

  return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold text-on-surface">
              Alex Rivera (synthetic patient)
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Authorized clinician view · Linden Community Clinic · Active care grant
            </p>
          </div>
          <StatusBadge tone="verified" label="Authorized access" />
        </div>

        <Card className="overflow-hidden">
          <div className="border-b border-outline bg-surface-muted px-5 py-3">
            <h2 className="text-[14px] font-semibold text-on-surface">
              Patient timeline
            </h2>
          </div>
          <ul className="divide-y divide-outline">
            {SYNTHETIC_TIMELINE.map((ev) => (
              <li
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div>
                  <p className="text-[14px] font-semibold text-on-surface">
                    {ev.title}
                  </p>
                  <p className="text-[13px] text-on-surface-muted">
                    {ev.summary} · Source: {ev.sourceLabel} · Author: {ev.authorLabel}
                  </p>
                </div>
                <span className="tabular-nums text-[12px] text-on-surface-muted">
                  {ev.dateLabel}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
  );
}
