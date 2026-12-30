import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ImageValidationError, validateAndStripPrescriptionImage } from "@/lib/image/sanitize";
import { extractLabReportWithGemini } from "@/lib/ocr/gemini-lab";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET_SCANS } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 60;

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { error: "Supabase server environment is not configured." },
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

  const { data: patientProfile, error: patientErr } = await supabase
    .from("patient_profiles")
    .select("id, home_org_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (patientErr || !patientProfile?.id || !patientProfile.home_org_id) {
    return NextResponse.json(
      { error: "Patient profile not found." },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file field." }, { status: 400 });
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let sanitized;
  try {
    sanitized = await validateAndStripPrescriptionImage(rawBuffer);
  } catch (err) {
    if (err instanceof ImageValidationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 400 });
    }
    return NextResponse.json({ error: "Image validation failed." }, { status: 400 });
  }

  const reportId = randomUUID();
  const storagePath = `${patientProfile.home_org_id}/${patientProfile.id}/labs/${reportId}.${sanitized.extension}`;

  const { error: uploadError } = await admin.storage
    .from(STORAGE_BUCKET_SCANS)
    .upload(storagePath, sanitized.buffer, {
      contentType: sanitized.mimeType,
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: uploadError.message || "Failed to store lab report." },
      { status: 500 },
    );
  }

  let extracted;
  let status: "needs_review" | "failed" = "needs_review";
  let failureMsg: string | null = null;

  try {
    extracted = await extractLabReportWithGemini(sanitized.buffer, sanitized.mimeType);
    if (!extracted.readable) {
      status = "failed";
      failureMsg = extracted.failure_reason || "Lab report image was unreadable.";
    }
  } catch (err) {
    status = "failed";
    failureMsg = err instanceof Error ? err.message : "Lab report OCR failed.";
  }

  const { data: inserted, error: insertErr } = await admin
    .from("lab_reports")
    .insert({
      id: reportId,
      patient_id: patientProfile.id,
      org_id: patientProfile.home_org_id,
      storage_path: storagePath,
      mime_type: sanitized.mimeType,
      report_title: extracted?.report_title ?? (file.name || "Lab Report"),
      lab_name: extracted?.lab_name ?? null,
      doctor_name: extracted?.doctor_name ?? null,
      patient_name_on_report: extracted?.patient_name ?? null,
      report_date: extracted?.report_date ?? null,
      summary: extracted?.summary ?? failureMsg,
      results: extracted?.results ?? [],
      flagged_fields: extracted?.flagged_fields ?? [],
      raw_ocr_text: extracted?.raw_text ?? null,
      status,
    })
    .select("*")
    .single();

  if (insertErr) {
    return NextResponse.json({ error: insertErr.message }, { status: 500 });
  }

  return NextResponse.json({ labReport: inserted }, { status: 201 });
}
