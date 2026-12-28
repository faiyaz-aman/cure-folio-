import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Returns live RLS-scoped Patient Overview data for the signed-in patient.
 */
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

  const [{ data: profile }, { data: patient }] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, timezone")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("patient_profiles")
      .select("id, display_name")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (!patient) {
    return NextResponse.json(
      { error: "Patient profile not found for signed-in user." },
      { status: 404 },
    );
  }

  const [
    { data: instances },
    { data: pendingRx },
    { data: nextAppt },
    { data: latestInteraction },
    { data: recentMeds },
  ] = await Promise.all([
    supabase
      .from("reminder_instances")
      .select("id, due_at, status, schedule_id")
      .eq("patient_id", patient.id)
      .in("status", ["pending", "claimed", "sent"])
      .order("due_at", { ascending: true })
      .limit(10),
    supabase
      .from("prescriptions")
      .select("id, reference_code, scan_type, created_at")
      .eq("patient_id", patient.id)
      .eq("status", "needs_review")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("appointments")
      .select("id, time_range, room_label, status")
      .eq("patient_id", patient.id)
      .in("status", ["booked", "confirmed"])
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("interaction_checks")
      .select("status, summary, is_demo, checked_at")
      .eq("patient_id", patient.id)
      .order("checked_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("medications")
      .select("id, medication_name, strength_value, strength_unit, source_type, verification_state, created_at")
      .eq("patient_id", patient.id)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  const fullName = profile?.full_name || patient.display_name || "Patient";
  const firstName = fullName.split(" ")[0] || "Patient";
  const initials = fullName
    .split(" ")
    .map((p: string) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return NextResponse.json({
    overview: {
      patientId: patient.id,
      patientFirstName: firstName,
      patientFullName: fullName,
      patientInitials: initials || "PT",
      timeZone: profile?.timezone || "UTC",
      asOfIso: new Date().toISOString(),
      dataSource: "supabase",
      reminders: (instances ?? []).map((inst) => ({
        id: inst.id,
        scheduledAtIso: inst.due_at,
        medicationLabel: "Scheduled medication",
        directionsSummary: `Reminder status: ${inst.status}`,
        deliveryState: inst.status === "sent" ? "delivered" : "scheduled",
        verificationState: "clinician_verified",
        takenAtLabel: null,
      })),
      pendingReviews: (pendingRx ?? []).map((rx) => ({
        id: rx.id,
        referenceCode: rx.reference_code || `Rx ${rx.id.slice(0, 6)}`,
        medicationSummary: "Extracted draft",
        scanTypeLabel: rx.scan_type === "handwritten" ? "Handwritten scan" : "Printed scan",
        flaggedField: "Review fields",
        rawOcrSnippet: "",
        uploadedAtLabel: new Date(rx.created_at).toLocaleDateString("en-US", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
      })),
      nextAppointment: nextAppt
        ? {
            id: nextAppt.id,
            dateTimeLabel: "Upcoming visit",
            clinicianName: "Assigned clinician",
            clinicName: nextAppt.room_label || "Clinic",
          }
        : null,
      interactionAlert:
        latestInteraction && latestInteraction.status === "potential_interaction_found"
          ? {
              status: latestInteraction.status,
              title: "Potential interaction flagged",
              medicationsSummary: "Confirmed medications",
              description: latestInteraction.summary,
              datasetVersion: "Reviewed rule set",
              reviewedDateLabel: new Date(latestInteraction.checked_at).toLocaleDateString("en-US"),
              isDemo: latestInteraction.is_demo,
            }
          : null,
      recentRecords: (recentMeds ?? []).map((m) => ({
        id: m.id,
        kind: "prescription",
        title: `${m.medication_name || "Medication"} ${m.strength_value || ""} ${m.strength_unit || ""}`.trim(),
        subtitle: `Source: ${m.source_type}`,
        dateLabel: new Date(m.created_at).toLocaleDateString("en-US", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        authorLabel: m.verification_state === "clinician_verified" ? "Clinician" : fullName,
        sourceLabel: m.source_type,
        verificationState: m.verification_state,
      })),
    },
  });
}
