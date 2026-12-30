import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { enqueuePrescriptionOcr, processPrescriptionJobById } from "@/lib/ocr/queue";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/**
 * Enqueues (or retries) OCR for an existing prescription stored in private
 * Supabase Storage. Processing runs after the response; /api/cron/ocr recovers
 * any jobs that are interrupted.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const { data: rx, error } = await supabase
    .from("prescriptions")
    .select("id, patient_id, org_id, storage_path, mime_type")
    .eq("id", id)
    .maybeSingle();

  if (error || !rx) {
    return NextResponse.json({ error: "Forbidden or not found" }, { status: 403 });
  }

  const mimeType = rx.mime_type === "image/png" ? "image/png" : "image/jpeg";

  await admin
    .from("prescriptions")
    .update({ status: "queued", failure_code: null, failure_detail: null })
    .eq("id", rx.id);

  const jobId = await enqueuePrescriptionOcr(
    {
      prescription_id: rx.id,
      patient_id: rx.patient_id,
      org_id: rx.org_id,
      storage_path: rx.storage_path,
      mime_type: mimeType,
    },
    {
      idempotencyKey: `ocr_retry:${rx.id}:${randomUUID().slice(0, 8)}`,
    },
  );

  if (!jobId) {
    return NextResponse.json({ error: "Could not enqueue OCR job." }, { status: 500 });
  }

  after(async () => {
    try {
      await processPrescriptionJobById(jobId);
    } catch {
      // Recovered by /api/cron/ocr.
    }
  });

  return NextResponse.json({ queued: true, jobId, prescriptionId: rx.id }, { status: 202 });
}
