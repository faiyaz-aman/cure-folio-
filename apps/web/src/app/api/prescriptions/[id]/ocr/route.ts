import { NextResponse } from "next/server";
import { processPrescriptionWithGemini } from "@/lib/ocr/process-prescription";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Triggers or retries direct Gemini Vision OCR for an existing prescription
 * stored in private Supabase Storage (`prescription-scans`).
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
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
  const result = await processPrescriptionWithGemini({
    prescriptionId: rx.id,
    patientId: rx.patient_id,
    orgId: rx.org_id,
    storagePath: rx.storage_path,
    mimeType,
  });

  return NextResponse.json({ result });
}
