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

  const [{ data: prescriptions }, { data: medications }, { data: deliveries }, { data: appointments }] =
    await Promise.all([
      supabase
        .from("prescriptions")
        .select("id, reference_code, scan_type, status, source_type, verification_state, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("medications")
        .select("id, medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, source_type, verification_state, active_for_reminders, created_at")
        .eq("is_active", true)
        .not("prescription_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("reminder_deliveries")
        .select("id, channel, payload_summary, delivered_at")
        .order("delivered_at", { ascending: false })
        .limit(20),
      supabase
        .from("appointments")
        .select("id, room_label, time_range, status, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const events = [
    ...(prescriptions ?? []).map((p) => ({
      id: `rx-${p.id}`,
      category: "prescription" as const,
      title: `${p.reference_code || "Prescription"} (${p.status})`,
      summary: `${p.scan_type || "unknown"} scan · ${p.source_type}`,
      dateLabel: new Date(p.created_at).toLocaleDateString("en-US", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      sortAt: p.created_at,
      sourceLabel: p.source_type,
      authorLabel: "Patient",
      verificationState:
        p.verification_state === "clinician_verified"
          ? ("clinician_verified" as const)
          : ("patient_reported" as const),
    })),
    ...(medications ?? []).map((m) => ({
      id: `med-${m.id}`,
      category: "medication" as const,
      title: `${m.medication_name || "Medication"} ${m.strength_value || ""} ${m.strength_unit || ""}`.trim(),
      summary: `${m.dose_value || ""} ${m.dose_unit || ""} · ${m.frequency || "Unconfirmed"}`.trim(),
      dateLabel: new Date(m.created_at).toLocaleDateString("en-US", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      sortAt: m.created_at,
      sourceLabel: m.source_type,
      authorLabel: m.verification_state === "clinician_verified" ? "Clinician" : "Patient",
      verificationState:
        m.verification_state === "clinician_verified"
          ? ("clinician_verified" as const)
          : ("patient_reported" as const),
    })),
    ...(deliveries ?? []).map((d) => ({
      id: `del-${d.id}`,
      category: "reminder" as const,
      title: `Reminder delivered (${d.channel})`,
      summary: d.payload_summary,
      dateLabel: new Date(d.delivered_at).toLocaleDateString("en-US", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      sortAt: d.delivered_at,
      sourceLabel: "Reminder dispatcher",
      authorLabel: "System",
      verificationState: "clinician_verified" as const,
    })),
    ...(appointments ?? []).map((a) => ({
      id: `appt-${a.id}`,
      category: "visit" as const,
      title: `Clinic visit (${a.status})`,
      summary: a.room_label || "Clinic appointment",
      dateLabel: new Date(a.created_at).toLocaleDateString("en-US", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      sortAt: a.created_at,
      sourceLabel: "Clinic schedule",
      authorLabel: "Scheduler",
      verificationState:
        a.status === "completed" ? ("completed" as const) : ("scheduled" as const),
    })),
  ].sort((a, b) => b.sortAt.localeCompare(a.sortAt));

  return NextResponse.json({ events });
}
