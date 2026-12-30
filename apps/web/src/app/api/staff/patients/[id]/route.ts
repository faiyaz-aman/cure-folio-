import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Authorized clinician-only view of a patient's medications and prescriptions.
 * RLS automatically returns 0 rows / denies schedulers and unauthorized clinicians.
 */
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

  const { data: patient, error: patErr } = await supabase
    .from("patient_profiles")
    .select("id, display_name, home_org_id")
    .eq("id", id)
    .maybeSingle();

  if (patErr || !patient) {
    return NextResponse.json({ error: "Forbidden or not found" }, { status: 403 });
  }

  const [{ data: medications, error: medErr }, { data: prescriptions }] =
    await Promise.all([
      supabase
        .from("medications")
        .select(
          "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, source_type, verification_state, active_for_reminders, created_at",
        )
        .eq("patient_id", id)
        .eq("is_active", true)
        .not("prescription_id", "is", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("prescriptions")
        .select("id, reference_code, scan_type, status, verification_state, created_at")
        .eq("patient_id", id)
        .order("created_at", { ascending: false }),
    ]);

  if (medErr) {
    return NextResponse.json({ error: medErr.message }, { status: 403 });
  }

  return NextResponse.json({
    patient,
    medications: medications ?? [],
    prescriptions: prescriptions ?? [],
  });
}
