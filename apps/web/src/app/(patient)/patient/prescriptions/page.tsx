"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ScanLine, Trash2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, PreviewStrip, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_PRESCRIPTIONS } from "@/lib/portal/synthetic-data";
import type { PortalPreviewMode, PrescriptionListItem } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

function statusTone(status: string) {
  switch (status) {
    case "queued":
      return { tone: "queued" as const, label: "Queued" };
    case "processing":
      return { tone: "processing" as const, label: "Processing" };
    case "needs_review":
      return { tone: "warning" as const, label: "Needs review" };
    case "approved":
      return { tone: "verified" as const, label: "Clinician-verified" };
    case "failed":
      return { tone: "danger" as const, label: "Failed" };
    default:
      return { tone: "neutral" as const, label: status };
  }
}

export default function PatientPrescriptionsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const supabaseReady = isSupabaseEnvConfigured();

  const deleteMutation = useMutation({
    mutationFn: async (rxId: string) => {
      const res = await fetch(`/api/prescriptions/${rxId}`, { method: "DELETE" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to delete prescription.");
      }
      return res.json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["patient-prescriptions"] });
      void queryClient.invalidateQueries({ queryKey: ["patient-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["patient-passport"] });
      void queryClient.invalidateQueries({ queryKey: ["patient-timeline"] });
    },
  });

  const query = useQuery<PrescriptionListItem[]>({
    queryKey: ["patient-prescriptions", mode, supabaseReady],
    queryFn: async () => {
      if (!supabaseReady || mode !== "synthetic") {
        return SYNTHETIC_PRESCRIPTIONS.filter(
          (r) => r.patientName === "Alex Rivera" || r.status === "failed",
        );
      }
      const res = await fetch("/api/prescriptions", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to load prescriptions.");
      }
      const json = (await res.json()) as {
        prescriptions: Array<{
          id: string;
          reference_code: string | null;
          scan_type: string | null;
          status: PrescriptionListItem["status"];
          source_type: PrescriptionListItem["sourceType"];
          verification_state: PrescriptionListItem["verificationState"];
          hospital_name: string | null;
          doctor_name: string | null;
          prescription_date: string | null;
          verified_medicine_names: string[] | null;
          overall_confidence: number | null;
          confidence_tier: PrescriptionListItem["confidenceTier"] | null;
          failure_code: string | null;
          created_at: string;
        }>;
      };
      return (json.prescriptions ?? []).map((p) => ({
        id: p.id,
        referenceCode: p.reference_code ?? `Rx ${p.id.slice(0, 6)}`,
        patientName: "You",
        medicationSummary: p.failure_code
          ? `Error: ${p.failure_code}`
          : p.verified_medicine_names && p.verified_medicine_names.length > 0
            ? `Medicines: ${p.verified_medicine_names.join(", ")}`
            : [p.hospital_name, p.doctor_name].filter(Boolean).join(" · ") || "Scanned prescription",
        scanType: p.scan_type === "handwritten" ? "Handwritten" : "Printed",
        status: p.status,
        flaggedCount: p.status === "needs_review" ? 1 : 0,
        uploadedAtLabel:
          p.prescription_date ||
          new Date(p.created_at).toLocaleDateString("en-US", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          }),
        sourceType: p.source_type,
        verificationState: p.verification_state,
        hospitalName: p.hospital_name,
        doctorName: p.doctor_name,
        verifiedMedicineNames: p.verified_medicine_names ?? [],
        overallConfidence: p.overall_confidence,
        confidenceTier: p.confidence_tier,
        orgName: p.hospital_name || "Clinic",
      }));
    },
    // Automatic status polling without manual refresh while OCR jobs are queued/processing
    refetchInterval: (q) => {
      const list = q.state.data ?? [];
      return list.some((r) => r.status === "queued" || r.status === "processing")
        ? 2000
        : false;
    },
  });

  const rows = query.data ?? [];

  return (
      <div className="space-y-6">
        <PreviewStrip mode={mode} onModeChange={setMode} />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Prescriptions
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Tracks OCR states (queued, processing, needs review, failed) automatically via TanStack Query once connected.
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => router.push("/patient/prescriptions/new" as Route)}
          >
            <ScanLine aria-hidden="true" className="h-4 w-4" />
            <span>Scan prescription</span>
          </Button>
        </div>

        {mode === "loading" ? (
          <div className="space-y-3" aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : mode === "error" ? (
          <StatePanel
            variant="error"
            title="Could not load prescriptions"
            description="Check your connection or retry."
            action={
              <Button variant="secondary" size="sm" onClick={() => setMode("synthetic")}>
                Retry
              </Button>
            }
          />
        ) : mode === "empty" ? (
          <StatePanel
            variant="empty"
            title="No scanned prescriptions yet"
            description="Upload a JPEG or PNG prescription photo to start extraction."
            action={
              <Button
                variant="primary"
                onClick={() => router.push("/patient/prescriptions/new" as Route)}
              >
                <ScanLine aria-hidden="true" className="h-4 w-4" />
                <span>Scan prescription</span>
              </Button>
            }
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline bg-surface-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                      Prescription
                    </th>
                    <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                      Type
                    </th>
                    <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                      Source
                    </th>
                    <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                      Uploaded
                    </th>
                    <th scope="col" className="px-4 py-3 text-right text-[12px] font-semibold text-on-surface-muted">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {rows.map((rx) => {
                    const badge =
                      rx.status === "approved" && rx.sourceType === "patient_reported"
                        ? { tone: "patient_reported" as const, label: "Patient-confirmed" }
                        : statusTone(rx.status);
                    return (
                      <tr key={rx.id} className="hover:bg-surface/60">
                        <td className="px-4 py-3.5">
                          <p className="text-[14px] font-semibold text-on-surface">
                            {rx.referenceCode}
                          </p>
                          <p className="text-[13px] text-on-surface-muted">
                            {rx.errorMessage ? rx.errorMessage : rx.medicationSummary}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-[13px] text-on-surface-muted">
                          {rx.scanType}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge tone={badge.tone} label={badge.label} role="status" />
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            tone={
                              rx.verificationState === "clinician_verified"
                                ? "verified"
                                : "patient_reported"
                            }
                            label={
                              rx.verificationState === "clinician_verified"
                                ? "Clinician-verified"
                                : rx.sourceType === "patient_reported"
                                  ? "Patient-reported"
                                  : "Unverified draft"
                            }
                          />
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-[13px] text-on-surface-muted">
                          {rx.uploadedAtLabel}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                router.push(`/patient/prescriptions/${rx.id}/review` as Route)
                              }
                            >
                              <span>{rx.status === "failed" ? "Inspect" : "Open"}</span>
                              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                            </Button>
                            {supabaseReady && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={deleteMutation.isPending}
                                aria-label={`Delete ${rx.referenceCode}`}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Delete ${rx.referenceCode} and all of its scanned medicines?`,
                                    )
                                  ) {
                                    deleteMutation.mutate(rx.id);
                                  }
                                }}
                              >
                                <Trash2 aria-hidden="true" className="h-3.5 w-3.5 text-danger" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
  );
}
