import "server-only";

import { randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  notifyPrescriptionOcrCompleted,
  notifyPrescriptionOcrFailed,
} from "@/lib/whatsapp/notifications";
import { processPrescriptionWithGemini } from "./process-prescription";

export interface OcrJobPayload {
  prescription_id: string;
  patient_id: string;
  org_id: string;
  storage_path: string;
  mime_type: "image/jpeg" | "image/png";
  uploaded_by?: string;
}

interface ClaimedJob {
  id: string;
  attempts?: number;
  payload: OcrJobPayload;
  worker_id?: string | null;
}

const RETRYABLE_FAILURE_CODES = new Set([
  "STORAGE_DOWNLOAD_FAILED",
  "GEMINI_API_ERROR",
  "GEMINI_EMPTY_RESPONSE",
  "GEMINI_INVALID_JSON",
  "GEMINI_SCHEMA_MISMATCH",
  "DB_PERSIST_FAILED",
  "OCR_QUEUE_FAILED",
]);

export async function enqueuePrescriptionOcr(
  payload: OcrJobPayload,
  options?: { idempotencyKey?: string; maxAttempts?: number },
): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data, error } = await admin
    .from("jobs")
    .insert({
      type: "ocr_prescription",
      payload,
      idempotency_key:
        options?.idempotencyKey ?? `ocr_prescription:${payload.prescription_id}`,
      max_attempts: options?.maxAttempts ?? 3,
    })
    .select("id")
    .single();

  if (error || !data) return null;
  return data.id as string;
}

async function executeClaimedJob(
  job: ClaimedJob,
  workerId: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;

  const payload = job.payload;
  if (!payload?.prescription_id || !payload.storage_path) {
    await admin.rpc("fail_job", {
      p_job_id: job.id,
      p_worker_id: workerId,
      p_error: { code: "INVALID_JOB_PAYLOAD", message: "Missing job payload fields." },
      p_retry_delay_seconds: 30,
    });
    return;
  }

  const result = await processPrescriptionWithGemini({
    prescriptionId: payload.prescription_id,
    patientId: payload.patient_id,
    orgId: payload.org_id,
    storagePath: payload.storage_path,
    mimeType: payload.mime_type,
  });

  if (result.status !== "failed") {
    await admin.rpc("complete_job", { p_job_id: job.id, p_worker_id: workerId });
    // WhatsApp notification is best-effort and never breaks OCR.
    try {
      await notifyPrescriptionOcrCompleted(payload.prescription_id);
    } catch (err) {
      console.error("[whatsapp] OCR completion notification failed", {
        prescriptionId: payload.prescription_id,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
    return;
  }

  const code = result.failureCode ?? "OCR_FAILED";
  if (RETRYABLE_FAILURE_CODES.has(code)) {
    const { data: nextStatus } = await admin.rpc("fail_job", {
      p_job_id: job.id,
      p_worker_id: workerId,
      p_error: { code, message: result.failureMessage ?? "OCR processing failed." },
      p_retry_delay_seconds: 30,
    });
    if (nextStatus === "queued") {
      await admin
        .from("prescriptions")
        .update({ status: "queued", failure_code: null, failure_detail: null })
        .eq("id", payload.prescription_id);
    } else if (nextStatus === "dead_letter") {
      await admin
        .from("prescriptions")
        .update({
          status: "failed",
          failure_code: code,
          failure_detail: {
            code,
            message: result.failureMessage ?? "OCR processing failed.",
          },
        })
        .eq("id", payload.prescription_id);
      try {
        await notifyPrescriptionOcrFailed(payload.prescription_id, code);
      } catch (err) {
        console.error("[whatsapp] OCR failure notification failed", {
          prescriptionId: payload.prescription_id,
          error: err instanceof Error ? err.message : "unknown",
        });
      }
    }
    return;
  }

  // Terminal OCR failure (e.g. unreadable scan): close the job permanently.
  await admin
    .from("jobs")
    .update({
      status: "dead_letter",
      error: { code, message: result.failureMessage ?? "OCR processing failed." },
      finished_at: new Date().toISOString(),
      claim_expires_at: null,
    })
    .eq("id", job.id)
    .eq("worker_id", workerId);
  try {
    await notifyPrescriptionOcrFailed(payload.prescription_id, code);
  } catch (err) {
    console.error("[whatsapp] OCR failure notification failed", {
      prescriptionId: payload.prescription_id,
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

/**
 * Claims one specific queued job by ID and runs it. Used inside Next.js
 * `after()` so uploads return immediately while OCR finishes in the background.
 */
export async function processPrescriptionJobById(jobId: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;

  const workerId = `nextjs-after-${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc("claim_job_by_id", {
    p_job_id: jobId,
    p_worker_id: workerId,
    p_lease_seconds: 240,
  });
  if (error || !data) return;

  const rows = Array.isArray(data) ? data : [data];
  const job = rows[0] as ClaimedJob | undefined;
  if (!job) return;

  await executeClaimedJob(job, workerId);
}

/**
 * Cron recovery worker: claims queued jobs (including expired leases from a
 * crashed/interrupted request) and processes up to `limit` of them.
 */
export async function processQueuedOcrJobs(
  limit = 3,
): Promise<{ processed: number; succeeded: number }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { processed: 0, succeeded: 0 };

  const workerId = `nextjs-cron-${randomUUID().slice(0, 8)}`;
  let processed = 0;
  let succeeded = 0;

  for (let i = 0; i < limit; i++) {
    const { data, error } = await admin.rpc("claim_next_job", {
      p_worker_id: workerId,
      p_lease_seconds: 240,
    });
    if (error || !data) break;

    const rows = Array.isArray(data) ? data : [data];
    const job = rows[0] as ClaimedJob | undefined;
    if (!job) break;

    processed += 1;
    const { data: rxBefore } = await admin
      .from("prescriptions")
      .select("status")
      .eq("id", job.payload?.prescription_id ?? "")
      .maybeSingle();

    await executeClaimedJob(job, workerId);

    const { data: rxAfter } = await admin
      .from("prescriptions")
      .select("status")
      .eq("id", job.payload?.prescription_id ?? "")
      .maybeSingle();
    if (
      rxAfter &&
      rxAfter.status !== "failed" &&
      rxAfter.status !== rxBefore?.status
    ) {
      succeeded += 1;
    }
  }

  return { processed, succeeded };
}
