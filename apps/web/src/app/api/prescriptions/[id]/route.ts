import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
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

  const { data: prescription, error } = await supabase
    .from("prescriptions")
    .select(
      "id, reference_code, patient_id, org_id, scan_type, status, source_type, verification_state, hospital_name, doctor_name, patient_name_on_rx, patient_id_on_rx, prescription_date, prerequisites, verified_medicine_names, overall_confidence, confidence_tier, failure_code, failure_detail, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (!prescription) {
    return NextResponse.json({ error: "Not found or forbidden" }, { status: 404 });
  }

  const [{ data: ocrResult }, { data: medications }] = await Promise.all([
    supabase
      .from("ocr_results")
      .select("id, engine_version, raw_text, boxes, field_provenance, mean_confidence, unresolved_field_count")
      .eq("prescription_id", id)
      .maybeSingle(),
    supabase
      .from("medications")
      .select(
        "id, medication_name, fuzzy_suggestions, strength_value, strength_unit, dose_value, dose_unit, route, frequency, duration_text, original_directions, is_prn, flagged_fields, ocr_confidence, confidence_tier, patient_verified_at, provenance, source_type, verification_state, active_for_reminders",
      )
      .eq("prescription_id", id)
      .order("created_at", { ascending: true }),
  ]);

  return NextResponse.json({
    prescription,
    ocrResult: ocrResult ?? null,
    medications: medications ?? [],
  });
}
