import { NextResponse } from "next/server";
import { computeDueUtcForLocalTime } from "@/lib/reminders/dispatcher";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function localDateKey(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days))
    .toISOString()
    .slice(0, 10);
}

function formatShortLocalTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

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

  const timeZone = profile?.timezone || "UTC";
  const nowIso = new Date().toISOString();
  const todayKey = localDateKey(nowIso, timeZone);
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const todayStartIso = computeDueUtcForLocalTime(
    todayKey,
    "00:00",
    timeZone,
  ).toISOString();
  const tomorrowStartIso = computeDueUtcForLocalTime(
    tomorrowKey,
    "00:00",
    timeZone,
  ).toISOString();

  const [
    { data: instances },
    { data: intakeEvents },
    { data: pendingRx },
    { data: nextAppt },
    { data: latestInteraction },
    { data: recentMeds },
  ] = await Promise.all([
    supabase
      .from("reminder_instances")
      .select(
        "id, due_at, status, schedule_id, local_occurrence_key, reminder_schedules!inner(status, timezone, local_times, medications(medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, original_directions, verification_state, is_active, prescription_id))",
      )
      .eq("patient_id", patient.id)
      .in("status", ["pending", "claimed", "sent"])
      .eq("reminder_schedules.status", "active")
      .gte("due_at", todayStartIso)
      .lt("due_at", tomorrowStartIso)
      .order("due_at", { ascending: true })
      .limit(100),
    supabase
      .from("reminder_intake_events")
      .select("reminder_instance_id, recorded_at")
      .eq("patient_id", patient.id)
      .order("recorded_at", { ascending: false })
      .limit(50),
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
      .eq("is_active", true)
      .not("prescription_id", "is", null)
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

  const takenByInstance = new Map<string, string>();
  for (const ev of intakeEvents ?? []) {
    if (!takenByInstance.has(ev.reminder_instance_id)) {
      takenByInstance.set(
        ev.reminder_instance_id,
        formatShortLocalTime(ev.recorded_at, timeZone),
      );
    }
  }

  const allInstances = [...(instances ?? [])]
    .filter((inst) => {
      const sched = Array.isArray(inst.reminder_schedules)
        ? inst.reminder_schedules[0]
        : inst.reminder_schedules;
      if (!sched || sched.status !== "active") return false;

      const medRaw = sched.medications;
      const med = Array.isArray(medRaw) ? medRaw[0] : medRaw;
      if (
        med &&
        (med.is_active === false || !med.prescription_id)
      ) {
        return false;
      }

      // Ignore historical occurrences whose time was replaced when settings
      // changed (e.g. an already-sent 02:33 row after moving to 03:09).
      const occurrenceKey = String(inst.local_occurrence_key ?? "");
      const occurrenceTime = occurrenceKey.split("T")[1]?.slice(0, 5) ?? "";
      const localTimes = Array.isArray(sched.local_times)
        ? (sched.local_times as unknown[])
        : [];
      return localTimes.some(
        (time) =>
          typeof time === "string" && time.slice(0, 5) === occurrenceTime,
      );
    })
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  const todaysInstances = allInstances.filter(
    (inst) => localDateKey(inst.due_at, timeZone) === todayKey,
  );
  const displayInstances =
    todaysInstances.length > 0 ? todaysInstances : allInstances.slice(0, 10);

  return NextResponse.json({
    overview: {
      patientId: patient.id,
      patientFirstName: firstName,
      patientFullName: fullName,
      patientInitials: initials || "PT",
      timeZone,
      asOfIso: nowIso,
      dataSource: "supabase",
      reminders: displayInstances.map((inst) => {
        const sched = Array.isArray(inst.reminder_schedules)
          ? inst.reminder_schedules[0]
          : inst.reminder_schedules;
        const medRaw = sched && "medications" in sched ? sched.medications : null;
        const med = (Array.isArray(medRaw) ? medRaw[0] : medRaw) as {
          medication_name?: string | null;
          strength_value?: string | null;
          strength_unit?: string | null;
          dose_value?: string | null;
          dose_unit?: string | null;
          frequency?: string | null;
          original_directions?: string | null;
          verification_state?: string | null;
        } | null;

        const medName = med?.medication_name?.trim() || "Scheduled medication";
        const strength = [med?.strength_value, med?.strength_unit]
          .filter(Boolean)
          .join(" ");
        const dose = [med?.dose_value, med?.dose_unit].filter(Boolean).join(" ");
        const freq = med?.frequency?.trim() || "";
        const directionsParts = [
          dose ? `Take ${dose}` : null,
          freq || null,
        ].filter(Boolean);

        return {
          id: inst.id,
          scheduledAtIso: inst.due_at,
          medicationLabel: strength ? `${medName} ${strength}` : medName,
          directionsSummary:
            directionsParts.join(" · ") ||
            med?.original_directions ||
            `Reminder status: ${inst.status}`,
          deliveryState: inst.status === "sent" ? "delivered" : "scheduled",
          verificationState:
            med?.verification_state === "clinician_verified"
              ? "clinician_verified"
              : "patient_reported",
          takenAtLabel: takenByInstance.get(inst.id) ?? null,
        };
      }),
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
