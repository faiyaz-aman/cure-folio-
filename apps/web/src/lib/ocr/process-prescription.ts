import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET_SCANS } from "@/lib/supabase/env";
import {
  GEMINI_OCR_MODEL,
  GeminiOcrError,
  classifyConfidenceTier,
  extractPrescriptionWithGemini,
  type ConfidenceTier,
} from "./gemini";

export interface ProcessPrescriptionResult {
  status: "needs_review" | "approved" | "failed";
  confidenceTier?: ConfidenceTier;
  overallConfidence?: number;
  failureCode?: string;
  failureMessage?: string;
  medicationCount: number;
}

/**
 * Runs Gemini Vision OCR directly on the server:
 * 1. Saves prescription header fields (hospital, doctor, patient name/ID, date, prerequisites)
 *    separately on `prescriptions`.
 * 2. Saves extracted medicines on `medications` with confidence & tier:
 *    - 100% (1.0): `auto_verified` (human intervention not required)
 *    - < 50% (< 0.5): `manual_check_required` (human must manually check)
 *    - 50%..99%: `needs_review`
 */
export async function processPrescriptionWithGemini(params: {
  prescriptionId: string;
  patientId: string;
  orgId: string;
  storagePath: string;
  mimeType: "image/jpeg" | "image/png";
  imageBuffer?: Buffer;
}): Promise<ProcessPrescriptionResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      status: "failed",
      failureCode: "SUPABASE_CONFIG_MISSING",
      failureMessage: "Supabase admin client is not configured.",
      medicationCount: 0,
    };
  }

  await admin
    .from("prescriptions")
    .update({ status: "processing" })
    .eq("id", params.prescriptionId);

  let imageBuffer = params.imageBuffer;
  if (!imageBuffer) {
    const { data: blob, error: dlErr } = await admin.storage
      .from(STORAGE_BUCKET_SCANS)
      .download(params.storagePath);

    if (dlErr || !blob) {
      await markFailed(admin, params.prescriptionId, "STORAGE_DOWNLOAD_FAILED", "Could not fetch prescription scan.");
      return {
        status: "failed",
        failureCode: "STORAGE_DOWNLOAD_FAILED",
        failureMessage: "Could not fetch prescription scan.",
        medicationCount: 0,
      };
    }
    imageBuffer = Buffer.from(await blob.arrayBuffer());
  }

  let extracted;
  try {
    extracted = await extractPrescriptionWithGemini(imageBuffer, params.mimeType);
  } catch (err) {
    const code = err instanceof GeminiOcrError ? err.code : "OCR_ERROR";
    const msg = err instanceof Error ? err.message : "OCR processing failed.";
    await markFailed(admin, params.prescriptionId, code, msg);
    return { status: "failed", failureCode: code, failureMessage: msg, medicationCount: 0 };
  }

  if (!extracted.readable || extracted.medications.length === 0) {
    const reason = extracted.failure_reason || "No readable medications detected in prescription.";
    await markFailed(admin, params.prescriptionId, "OCR_UNREADABLE", reason);
    return { status: "failed", failureCode: "OCR_UNREADABLE", failureMessage: reason, medicationCount: 0 };
  }

  const meanConf = Number(
    (
      extracted.medications.reduce((acc, m) => acc + m.confidence, 0) /
      extracted.medications.length
    ).toFixed(3),
  );
  const unresolvedCount = extracted.medications.reduce(
    (acc, m) => acc + m.flagged_fields.length,
    0,
  );
  const minMedConf = Math.min(...extracted.medications.map((m) => m.confidence));
  const overallTier = classifyConfidenceTier(minMedConf, unresolvedCount);

  const boxes = extracted.medications.map((m, idx) => ({
    idx,
    text: m.original_directions || m.medication_name || "",
    confidence: m.confidence,
  }));

  await admin.from("ocr_results").upsert(
    {
      prescription_id: params.prescriptionId,
      engine_version: GEMINI_OCR_MODEL,
      raw_text: extracted.raw_text,
      boxes,
      field_provenance: {
        model: GEMINI_OCR_MODEL,
        medication_count: extracted.medications.length,
        overall_tier: overallTier,
      },
      mean_confidence: meanConf,
      unresolved_field_count: unresolvedCount,
    },
    { onConflict: "prescription_id" },
  );

  await admin
    .from("medications")
    .delete()
    .eq("prescription_id", params.prescriptionId)
    .eq("source_type", "ocr_draft")
    .eq("verification_state", "unverified");

  const medRows = extracted.medications.map((m, idx) => {
    const tier = classifyConfidenceTier(m.confidence, m.flagged_fields.length);
    return {
      patient_id: params.patientId,
      org_id: params.orgId,
      prescription_id: params.prescriptionId,
      medication_name: m.medication_name,
      fuzzy_suggestions: [],
      strength_value: m.strength_value,
      strength_unit: m.strength_unit,
      dose_value: m.dose_value,
      dose_unit: m.dose_unit,
      route: m.route,
      frequency: m.frequency,
      duration_text: m.duration_text,
      original_directions: m.original_directions,
      is_prn: m.is_prn,
      flagged_fields: m.flagged_fields,
      ocr_confidence: Number(m.confidence.toFixed(3)),
      confidence_tier: tier,
      provenance: { model: GEMINI_OCR_MODEL, idx, confidence: m.confidence, tier },
      source_type: "ocr_draft",
      verification_state: "unverified",
      active_for_reminders: false,
    };
  });

  const { error: insertMedErr } = await admin.from("medications").insert(medRows);
  if (insertMedErr) {
    await markFailed(admin, params.prescriptionId, "DB_PERSIST_FAILED", insertMedErr.message);
    return {
      status: "failed",
      failureCode: "DB_PERSIST_FAILED",
      failureMessage: insertMedErr.message,
      medicationCount: 0,
    };
  }

  // If 100% confident across all meds (0 flagged fields), human intervention is not required
  const nextRxStatus: "needs_review" | "approved" =
    overallTier === "auto_verified" ? "approved" : "needs_review";
  const verifiedNames =
    overallTier === "auto_verified"
      ? extracted.medications
          .map((m) => m.medication_name)
          .filter((n): n is string => Boolean(n))
      : [];

  await admin
    .from("prescriptions")
    .update({
      scan_type: extracted.scan_type,
      hospital_name: extracted.header.hospital_name,
      doctor_name: extracted.header.doctor_name,
      patient_name_on_rx: extracted.header.patient_name,
      patient_id_on_rx: extracted.header.patient_id,
      prescription_date: extracted.header.prescription_date,
      prerequisites: extracted.header.prerequisites,
      overall_confidence: meanConf,
      confidence_tier: overallTier,
      verified_medicine_names: verifiedNames,
      status: nextRxStatus,
      failure_code: null,
      failure_detail: null,
    })
    .eq("id", params.prescriptionId);

  return {
    status: nextRxStatus,
    confidenceTier: overallTier,
    overallConfidence: meanConf,
    medicationCount: medRows.length,
  };
}

async function markFailed(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  prescriptionId: string,
  code: string,
  message: string,
) {
  await admin
    .from("prescriptions")
    .update({
      status: "failed",
      failure_code: code,
      failure_detail: { code, message },
    })
    .eq("id", prescriptionId);
}
