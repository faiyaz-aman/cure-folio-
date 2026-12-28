"use client";

import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Button, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_REVIEWS } from "@/lib/portal/synthetic-data";
import type { PrescriptionReviewRecord } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";
import { ReviewSplitWorkspace } from "./ReviewSplitWorkspace";

interface ApiPrescriptionResponse {
  prescription: {
    id: string;
    reference_code: string | null;
    patient_id: string;
    org_id: string;
    scan_type: string | null;
    status: PrescriptionReviewRecord["status"];
    hospital_name: string | null;
    doctor_name: string | null;
    patient_name_on_rx: string | null;
    patient_id_on_rx: string | null;
    prescription_date: string | null;
    prerequisites: string[] | null;
    verified_medicine_names: string[] | null;
    overall_confidence: number | null;
    confidence_tier: PrescriptionReviewRecord["confidenceTier"] | null;
    failure_code: string | null;
    created_at: string;
  };
  ocrResult: {
    raw_text: string;
    boxes: Array<{ idx: number; text: string; confidence: number }>;
  } | null;
  medications: Array<{
    id: string;
    medication_name: string | null;
    fuzzy_suggestions: Array<{ name: string; score: number }>;
    strength_value: string | null;
    strength_unit: string | null;
    dose_value: string | null;
    dose_unit: string | null;
    route: string | null;
    frequency: string | null;
    duration_text: string | null;
    original_directions: string | null;
    is_prn: boolean;
    flagged_fields: string[];
    ocr_confidence: number | null;
    confidence_tier: PrescriptionReviewRecord["confidenceTier"] | null;
    source_type: "ocr_draft" | "patient_reported" | "clinician_verified";
    verification_state: "unverified" | "clinician_verified";
    active_for_reminders: boolean;
  }>;
}

export function LivePrescriptionReview({
  id,
  mode,
  backHref,
}: {
  id: string;
  mode: "patient" | "clinician";
  backHref: Route;
}) {
  const router = useRouter();
  const supabaseReady = isSupabaseEnvConfigured();
  const isSyntheticId = id.startsWith("rx-");

  const rxQuery = useQuery<ApiPrescriptionResponse | null>({
    queryKey: ["prescription-detail", id, supabaseReady],
    enabled: supabaseReady && !isSyntheticId,
    queryFn: async () => {
      const res = await fetch(`/api/prescriptions/${id}`, { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        throw new Error("FORBIDDEN");
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to load prescription.");
      }
      return (await res.json()) as ApiPrescriptionResponse;
    },
    refetchInterval: (q) => {
      const status = q.state.data?.prescription.status;
      return status === "queued" || status === "processing" ? 2000 : false;
    },
  });

  const signedUrlQuery = useQuery<string | null>({
    queryKey: ["prescription-signed-url", id],
    enabled: supabaseReady && !isSyntheticId && Boolean(rxQuery.data?.prescription),
    queryFn: async () => {
      const res = await fetch(`/api/prescriptions/${id}/signed-url`, {
        cache: "no-store",
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { signedUrl?: string };
      return json.signedUrl ?? null;
    },
    staleTime: 45_000,
  });

  if (!supabaseReady || isSyntheticId) {
    const fallback = SYNTHETIC_REVIEWS[id] ?? SYNTHETIC_REVIEWS["rx-4092"]!;
    return (
      <ReviewSplitWorkspace
        record={fallback}
        mode={mode}
        backHref={backHref}
      />
    );
  }

  if (rxQuery.isPending) {
    return (
      <div className="space-y-4" aria-busy="true">
        <SkeletonRow className="h-16" />
        <SkeletonRow className="h-80" />
      </div>
    );
  }

  if (rxQuery.isError) {
    const msg = rxQuery.error instanceof Error ? rxQuery.error.message : "";
    if (msg === "FORBIDDEN") {
      return (
        <StatePanel
          variant="denied"
          title="Access restricted"
          description="You do not have permission to view this prescription scan."
          action={
            <Button variant="secondary" onClick={() => router.push(backHref)}>
              Back
            </Button>
          }
        />
      );
    }
    return (
      <StatePanel
        variant="error"
        title="Could not load prescription"
        description={msg || "Try again shortly."}
        action={
          <Button variant="secondary" onClick={() => rxQuery.refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  const data = rxQuery.data;
  if (!data) return null;

  const { prescription, ocrResult, medications } = data;

  if (prescription.status === "queued" || prescription.status === "processing") {
    return (
      <StatePanel
        variant="empty"
        title="Processing prescription with Gemini Vision…"
        description="Structured extraction is finishing. This page updates automatically."
        action={
          <div className="flex items-center justify-center gap-3">
            <StatusBadge tone="processing" label="Processing" role="status" />
            <Button variant="secondary" size="sm" onClick={() => router.push(backHref)}>
              Back to list
            </Button>
          </div>
        }
      />
    );
  }

  if (prescription.status === "failed") {
    return (
      <StatePanel
        variant="error"
        title="OCR extraction failed"
        description={`Error code: ${prescription.failure_code ?? "OCR_FAILED"}. You can retry extraction or upload a clearer photo.`}
        action={
          <div className="flex justify-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                await fetch(`/api/prescriptions/${id}/ocr`, { method: "POST" });
                rxQuery.refetch();
              }}
            >
              Retry OCR
            </Button>
            <Button variant="secondary" size="sm" onClick={() => router.push(backHref)}>
              Back to list
            </Button>
          </div>
        }
      />
    );
  }

  const mapped: PrescriptionReviewRecord = {
    id: prescription.id,
    referenceCode: prescription.reference_code ?? `Rx ${prescription.id.slice(0, 6)}`,
    patientId: prescription.patient_id,
    patientName: prescription.patient_name_on_rx ?? "Patient",
    clinicLabel: prescription.hospital_name ?? "Clinic",
    prescriberLabel: prescription.doctor_name ?? "Prescription scan",
    scanType: prescription.scan_type === "handwritten" ? "Handwritten" : "Printed",
    status: prescription.status,
    uploadedAtLabel: new Date(prescription.created_at).toLocaleDateString("en-US", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    header: {
      hospitalName: prescription.hospital_name,
      doctorName: prescription.doctor_name,
      patientNameOnRx: prescription.patient_name_on_rx,
      patientIdOnRx: prescription.patient_id_on_rx,
      prescriptionDate: prescription.prescription_date,
      prerequisites: prescription.prerequisites ?? [],
    },
    verifiedMedicineNames: prescription.verified_medicine_names ?? [],
    overallConfidence: prescription.overall_confidence,
    confidenceTier: prescription.confidence_tier,
    rawOcrFullText: ocrResult?.raw_text ?? "",
    boxes: [],
    medications: medications.map((m) => ({
      id: m.id,
      medicationName: m.medication_name ?? "",
      fuzzySuggestions: (m.fuzzy_suggestions ?? []).map(
        (s) => `${s.name} (${s.score})`,
      ),
      strengthValue: m.strength_value ?? "",
      strengthUnit: m.strength_unit ?? "",
      doseValue: m.dose_value ?? "",
      doseUnit: m.dose_unit ?? "",
      route: m.route ?? "",
      frequency: m.frequency ?? "",
      durationText: m.duration_text ?? "",
      originalDirections: m.original_directions ?? "",
      isPrn: m.is_prn,
      flaggedFields: m.flagged_fields ?? [],
      rawOcrText: m.original_directions ?? "",
      provenanceNote: "Gemini 2.5 Flash",
      boxId: "",
      ocrConfidence: m.ocr_confidence,
      confidenceTier: m.confidence_tier,
      sourceType: m.source_type,
      verificationState: m.verification_state,
      activeForReminders: m.active_for_reminders,
    })),
  };

  return (
    <ReviewSplitWorkspace
      record={mapped}
      mode={mode}
      backHref={backHref}
      signedImageUrl={signedUrlQuery.data ?? null}
    />
  );
}
