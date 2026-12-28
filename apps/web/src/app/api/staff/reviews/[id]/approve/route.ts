import { NextResponse } from "next/server";
import { z } from "zod";
import { expandReminderSchedule } from "@/lib/reminders/dispatcher";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const approvedMedSchema = z.object({
  id: z.string().uuid(),
  medicationName: z.string().trim().min(1),
  strengthValue: z.string().trim().nullable(),
  strengthUnit: z.string().trim().nullable(),
  doseValue: z.string().trim().nullable(),
  doseUnit: z.string().trim().nullable(),
  route: z.string().trim().min(1, "Route is required for clinician verification."),
  frequency: z.string().trim().min(1, "Frequency is required for clinician verification."),
  durationText: z.string().trim().nullable(),
  originalDirections: z.string().trim().nullable(),
  isPrn: z.boolean(),
  activateReminders: z.boolean(),
  localTimes: z.array(z.string().regex(/^\d{2}:\d{2}$/)).default(["08:00"]),
});

const approveBodySchema = z.object({
  medications: z.array(approvedMedSchema).min(1),
});

/**
 * Clinician-only approval & reminder activation endpoint.
 * - Verifies RLS clinician access on the prescription.
 * - Enforces PRN guard (as-needed instructions never receive fixed dose times).
 * - Supersedes any prior pending reminder instances for modified medications.
 */
export async function POST(
  request: Request,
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
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = approveBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid approval payload." },
      { status: 400 },
    );
  }

  // Verify user is an authorized clinician for this prescription's org/patient
  const { data: rx } = await supabase
    .from("prescriptions")
    .select("id, patient_id, org_id")
    .eq("id", id)
    .maybeSingle();

  if (!rx) {
    return NextResponse.json({ error: "Forbidden or not found" }, { status: 403 });
  }

  const { data: membership } = await supabase
    .from("org_memberships")
    .select("role")
    .eq("org_id", rx.org_id)
    .eq("user_id", user.id)
    .eq("role", "clinician")
    .eq("active", true)
    .maybeSingle();

  if (!membership) {
    await admin.from("audit_logs").insert({
      org_id: rx.org_id,
      actor_user_id: user.id,
      action: "CLINICIAN_APPROVE_ATTEMPT",
      target_type: "prescription",
      target_id: id,
      outcome: "denied",
    });
    return NextResponse.json(
      { error: "Only an authorized clinician can verify and activate medications." },
      { status: 403 },
    );
  }

  // Fetch patient's IANA timezone
  const { data: patientRow } = await admin
    .from("patient_profiles")
    .select("user_id")
    .eq("id", rx.patient_id)
    .single();
  const { data: profileRow } = patientRow?.user_id
    ? await admin
        .from("profiles")
        .select("timezone")
        .eq("id", patientRow.user_id)
        .single()
    : { data: null };
  const patientTimezone = profileRow?.timezone || "UTC";

  for (const med of parsed.data.medications) {
    const canActivate = med.activateReminders && !med.isPrn;

    const { error: medErr } = await supabase
      .from("medications")
      .update({
        medication_name: med.medicationName,
        strength_value: med.strengthValue,
        strength_unit: med.strengthUnit,
        dose_value: med.doseValue,
        dose_unit: med.doseUnit,
        route: med.route,
        frequency: med.frequency,
        duration_text: med.durationText,
        original_directions: med.originalDirections,
        is_prn: med.isPrn,
        flagged_fields: [],
        source_type: "clinician_verified",
        verification_state: "clinician_verified",
        active_for_reminders: canActivate,
        verified_by: user.id,
        verified_at: new Date().toISOString(),
      })
      .eq("id", med.id)
      .eq("prescription_id", id);

    if (medErr) {
      return NextResponse.json({ error: medErr.message }, { status: 403 });
    }

    // Supersede any existing active reminder schedules for this medication
    const { data: existingSchedules } = await admin
      .from("reminder_schedules")
      .select("id")
      .eq("medication_id", med.id)
      .eq("status", "active");

    for (const sched of existingSchedules ?? []) {
      await admin.rpc("supersede_pending_reminders", { p_schedule_id: sched.id });
      await admin
        .from("reminder_schedules")
        .update({ status: "superseded" })
        .eq("id", sched.id);
    }

    if (canActivate && med.localTimes.length > 0) {
      const { data: newSched } = await admin
        .from("reminder_schedules")
        .insert({
          patient_id: rx.patient_id,
          org_id: rx.org_id,
          medication_id: med.id,
          timezone: patientTimezone,
          local_times: med.localTimes.map((t) => `${t}:00`),
          status: "active",
          created_by: user.id,
        })
        .select("id")
        .single();

      if (newSched?.id) {
        await expandReminderSchedule(newSched.id);
      }
    }
  }

  await supabase
    .from("prescriptions")
    .update({
      status: "approved",
      source_type: "clinician_verified",
      verification_state: "clinician_verified",
      verified_by: user.id,
      verified_at: new Date().toISOString(),
    })
    .eq("id", id);

  await admin.from("audit_logs").insert({
    org_id: rx.org_id,
    actor_user_id: user.id,
    actor_role: "clinician",
    action: "PRESCRIPTION_CLINICIAN_APPROVED",
    target_type: "prescription",
    target_id: id,
    outcome: "allowed",
    metadata: { medication_count: parsed.data.medications.length },
  });

  return NextResponse.json({ approved: true, verificationState: "clinician_verified" });
}
