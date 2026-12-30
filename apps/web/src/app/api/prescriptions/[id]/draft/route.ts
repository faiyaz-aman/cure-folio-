import { NextResponse } from "next/server";
import { z } from "zod";
import { dispatchDueReminders, expandReminderSchedule } from "@/lib/reminders/dispatcher";
import {
  normalizeReminderPreferences,
  resolveTimesFromFrequency,
} from "@/lib/reminders/frequency";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const draftItemSchema = z.object({
  id: z.string().uuid(),
  medicationName: z.string().trim().min(1, "Medication name is required."),
  strengthValue: z.string().trim().nullable(),
  strengthUnit: z.string().trim().nullable(),
  doseValue: z.string().trim().nullable(),
  doseUnit: z.string().trim().nullable(),
  route: z.string().trim().nullable(),
  frequency: z.string().trim().nullable(),
  durationText: z.string().trim().nullable(),
  originalDirections: z.string().trim().nullable(),
  isPrn: z.boolean(),
});

const patchDraftSchema = z.object({
  confirm: z.boolean().optional().default(true),
  medications: z.array(draftItemSchema).min(1),
});

/**
 * Patient verification & direct reminder activation endpoint.
 * Batches DB writes and schedule expansions in parallel for fast response times.
 */
export async function PATCH(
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

  const parsed = patchDraftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid draft payload." },
      { status: 400 },
    );
  }

  const [{ data: rx }, { data: profileRow }] = await Promise.all([
    supabase
      .from("prescriptions")
      .select("id, org_id, patient_id")
      .eq("id", id)
      .maybeSingle(),
    admin
      .from("profiles")
      .select("timezone, reminder_preferences")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  if (!rx) {
    return NextResponse.json({ error: "Forbidden or not found" }, { status: 403 });
  }

  const patientTimezone = profileRow?.timezone || "UTC";
  const prefs = normalizeReminderPreferences(profileRow?.reminder_preferences);
  const verifiedAt = new Date().toISOString();
  const verifiedNames = parsed.data.medications.map((m) => m.medicationName);
  const medIds = parsed.data.medications.map((m) => m.id);

  // 1. Update all medication rows & fetch existing active schedules in parallel
  const [medUpdates, { data: existingSchedules }] = await Promise.all([
    Promise.all(
      parsed.data.medications.map((med) =>
        supabase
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
            source_type: "patient_reported",
            verification_state: "unverified",
            active_for_reminders: !med.isPrn,
            author_user_id: user.id,
            ...(parsed.data.confirm ? { patient_verified_at: verifiedAt } : {}),
          })
          .eq("id", med.id)
          .eq("prescription_id", id),
      ),
    ),
    admin
      .from("reminder_schedules")
      .select("id")
      .in("medication_id", medIds)
      .eq("status", "active"),
  ]);

  const firstErr = medUpdates.find((r) => r.error)?.error;
  if (firstErr) {
    return NextResponse.json({ error: firstErr.message }, { status: 403 });
  }

  // 2. Supersede old schedules in parallel & batch-insert new schedules
  const schedulesToInsert = parsed.data.medications
    .filter((med) => !med.isPrn)
    .map((med) => {
      const localTimes = resolveTimesFromFrequency(med.frequency, med.isPrn, prefs);
      return localTimes.length > 0
        ? {
            patient_id: rx.patient_id,
            org_id: rx.org_id,
            medication_id: med.id,
            timezone: patientTimezone,
            local_times: localTimes.map((t) => `${t}:00`),
            status: "active",
            created_by: user.id,
          }
        : null;
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const oldIds = (existingSchedules ?? []).map((s) => s.id);
  const [, insertedSchedulesRes] = await Promise.all([
    oldIds.length > 0
      ? Promise.all([
          ...oldIds.map((schedId) =>
            admin.rpc("supersede_pending_reminders", { p_schedule_id: schedId }),
          ),
          admin
            .from("reminder_schedules")
            .update({ status: "superseded" })
            .in("id", oldIds),
        ])
      : Promise.resolve(null),
    schedulesToInsert.length > 0
      ? admin.from("reminder_schedules").insert(schedulesToInsert).select("id")
      : Promise.resolve({ data: [] as Array<{ id: string }> }),
  ]);

  const newScheds = insertedSchedulesRes.data ?? [];

  // 3. Expand all new schedules in parallel & update prescription + audit log in parallel
  const [expandedCounts] = await Promise.all([
    Promise.all(newScheds.map((s) => expandReminderSchedule(s.id))),
    admin
      .from("prescriptions")
      .update({
        verified_medicine_names: verifiedNames,
        source_type: "patient_reported",
        status: "approved",
      })
      .eq("id", id),
    admin.from("audit_logs").insert({
      org_id: rx.org_id,
      actor_user_id: user.id,
      actor_role: "patient",
      action: "PATIENT_VERIFIED_AND_SCHEDULED_REMINDERS",
      target_type: "prescription",
      target_id: id,
      outcome: "allowed",
      metadata: {
        verified_count: verifiedNames.length,
        reminders_activated: newScheds.length,
      },
    }),
  ]);

  const scheduledInstances = expandedCounts.reduce((a, b) => a + b, 0);

  // Fire due check in background without delaying the HTTP response
  void dispatchDueReminders(20, { patientId: rx.patient_id }).catch(() => null);

  return NextResponse.json({
    saved: true,
    verifiedMedicineNames: verifiedNames,
    remindersActivated: newScheds.length,
    scheduledInstances,
  });
}
