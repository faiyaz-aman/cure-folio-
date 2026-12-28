import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { validateAndStripPrescriptionImage, ImageValidationError } from "@/lib/image/sanitize";
import { processPrescriptionWithGemini } from "@/lib/ocr/process-prescription";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET_SCANS } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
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

  // Scoped to signed-in user: RLS automatically enforces patient/clinician scope and denies schedulers.
  const { data, error } = await supabase
    .from("prescriptions")
    .select(
      "id, reference_code, scan_type, status, source_type, verification_state, hospital_name, doctor_name, prescription_date, verified_medicine_names, overall_confidence, confidence_tier, failure_code, created_at, updated_at",
    )
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ prescriptions: data ?? [] });
}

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
      { error: "Only a registered patient with an assigned clinic organization can upload scans." },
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

  const prescriptionId = randomUUID();
  const storagePath = `${patientProfile.home_org_id}/${patientProfile.id}/${prescriptionId}.${sanitized.extension}`;

  const { error: uploadError } = await admin.storage
    .from(STORAGE_BUCKET_SCANS)
    .upload(storagePath, sanitized.buffer, {
      contentType: sanitized.mimeType,
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: "Failed to store prescription scan." },
      { status: 500 },
    );
  }

  const { data: insertedRx, error: rxErr } = await supabase
    .from("prescriptions")
    .insert({
      id: prescriptionId,
      patient_id: patientProfile.id,
      org_id: patientProfile.home_org_id,
      uploaded_by: user.id,
      storage_path: storagePath,
      mime_type: sanitized.mimeType,
      byte_size: sanitized.byteSize,
      width_px: sanitized.widthPx,
      height_px: sanitized.heightPx,
      sha256_hex: sanitized.sha256Hex,
      exif_stripped: true,
      status: "queued",
      source_type: "ocr_draft",
      verification_state: "unverified",
    })
    .select("id, status, created_at")
    .single();

  if (rxErr || !insertedRx) {
    await admin.storage.from(STORAGE_BUCKET_SCANS).remove([storagePath]);
    return NextResponse.json(
      { error: rxErr?.message ?? "Could not create prescription record." },
      { status: 403 },
    );
  }

  // Run Gemini 2.5 Flash Vision OCR directly on the server (no background Python worker)
  const ocrResult = await processPrescriptionWithGemini({
    prescriptionId,
    patientId: patientProfile.id,
    orgId: patientProfile.home_org_id,
    storagePath,
    mimeType: sanitized.mimeType,
    imageBuffer: sanitized.buffer,
  });

  await admin.from("audit_logs").insert({
    org_id: patientProfile.home_org_id,
    actor_user_id: user.id,
    actor_role: "patient",
    action: "PRESCRIPTION_UPLOADED",
    target_type: "prescription",
    target_id: prescriptionId,
    outcome: "allowed",
    metadata: {
      mime_type: sanitized.mimeType,
      byte_size: sanitized.byteSize,
      ocr_status: ocrResult.status,
    },
  });

  return NextResponse.json(
    {
      prescription: {
        ...insertedRx,
        status: ocrResult.status,
      },
      ocrResult,
    },
    { status: 201 },
  );
}
