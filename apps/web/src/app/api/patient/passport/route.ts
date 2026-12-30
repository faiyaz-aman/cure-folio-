import { NextResponse } from "next/server";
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

  const [
    { data: prescriptions },
    { data: labReports },
    { data: medications },
    { data: appointments },
    { data: shares },
    { data: accessLogs },
  ] = await Promise.all([
    supabase
      .from("prescriptions")
      .select(
        "id, reference_code, scan_type, status, source_type, verification_state, hospital_name, doctor_name, prescription_date, prerequisites, verified_medicine_names, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("lab_reports")
      .select(
        "id, report_title, lab_name, doctor_name, report_date, summary, results, flagged_fields, status, verified_at, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("medications")
      .select(
        "id, prescription_id, medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, duration_text, source_type, verification_state, patient_verified_at, created_at",
      )
      .eq("is_active", true)
      .not("prescription_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("appointments")
      .select("id, room_label, status, created_at")
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("passport_shares")
      .select(
        "id, share_token, recipient_label, selected_prescriptions, selected_lab_reports, selected_medications, expires_at, revoked_at, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("passport_share_access_logs")
      .select("id, share_id, accessed_at, viewer_hint, ip_prefix")
      .order("accessed_at", { ascending: false })
      .limit(100),
  ]);

  const logsByShare = new Map<string, typeof accessLogs>();
  for (const log of accessLogs ?? []) {
    const list = logsByShare.get(log.share_id) ?? [];
    list.push(log);
    logsByShare.set(log.share_id, list);
  }

  return NextResponse.json(
    {
      prescriptions: prescriptions ?? [],
      labReports: labReports ?? [],
      medications: medications ?? [],
      appointments: appointments ?? [],
      shares: (shares ?? []).map((s) => ({
        ...s,
        accessLogs: logsByShare.get(s.id) ?? [],
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
