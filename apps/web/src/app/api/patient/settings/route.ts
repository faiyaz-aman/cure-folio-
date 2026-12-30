import { NextResponse } from "next/server";
import { z } from "zod";
import { expandActiveReminderSchedules } from "@/lib/reminders/dispatcher";
import {
  normalizeReminderPreferences,
  reminderPreferencesSchema,
  resolveTimesFromFrequency,
} from "@/lib/reminders/frequency";
import { ianaTimezoneSchema } from "@/lib/schemas/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const settingsSchema = z.object({
  timezone: ianaTimezoneSchema,
  reminderPreferences: reminderPreferencesSchema.optional(),
});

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

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone, full_name, reminder_preferences")
    .eq("id", user.id)
    .maybeSingle();

  return NextResponse.json({
    timezone: profile?.timezone ?? "UTC",
    fullName: profile?.full_name ?? "",
    reminderPreferences: normalizeReminderPreferences(profile?.reminder_preferences),
  });
}

export async function PATCH(request: Request) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings." },
      { status: 400 },
    );
  }

  const nextPrefs = normalizeReminderPreferences(parsed.data.reminderPreferences);

  const { error } = await supabase
    .from("profiles")
    .update({
      timezone: parsed.data.timezone,
      ...(parsed.data.reminderPreferences ? { reminder_preferences: nextPrefs } : {}),
    })
    .eq("id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Rebuild active reminder schedules/instances when times or timezone changed.
  let updatedSchedules = 0;
  if (admin) {
    const { data: patient } = await admin
      .from("patient_profiles")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (patient?.id) {
      const { data: schedules } = await admin
        .from("reminder_schedules")
        .select("id, medication_id, medications(frequency, is_prn)")
        .eq("patient_id", patient.id)
        .eq("status", "active");

      const activeSchedules = schedules ?? [];

      await Promise.all(
        activeSchedules.map((sched) => {
          const medRel = Array.isArray(sched.medications)
            ? sched.medications[0]
            : sched.medications;
          const frequency =
            (medRel as { frequency?: string | null } | null)?.frequency ?? null;
          const isPrn = Boolean(
            (medRel as { is_prn?: boolean } | null)?.is_prn,
          );
          const localTimes = sched.medication_id
            ? resolveTimesFromFrequency(frequency, isPrn, nextPrefs)
            : [];

          const scheduleUpdate = {
            timezone: parsed.data.timezone,
            ...(localTimes.length > 0
              ? { local_times: localTimes.map((t) => `${t}:00`) }
              : {}),
          };

          return Promise.all([
            admin
              .from("reminder_schedules")
              .update(scheduleUpdate)
              .eq("id", sched.id),
            // Pending/superseded instances have no deliveries yet. Delete them so
            // expansion can recreate them with the new local times/timezone
            // instead of being skipped by the occurrence-key unique constraint.
            admin
              .from("reminder_instances")
              .delete()
              .eq("schedule_id", sched.id)
              .in("status", ["pending", "superseded"]),
          ]);
        }),
      );

      // Expand from each schedule's local "today" for the next 7 days. Using the
      // schedule's starts_on date here would generate only already-past dates
      // for older schedules, leaving the dashboard unchanged.
      await expandActiveReminderSchedules(7, patient.id);
      updatedSchedules = activeSchedules.length;
    }
  }

  return NextResponse.json({
    saved: true,
    timezone: parsed.data.timezone,
    reminderPreferences: nextPrefs,
    updatedSchedules,
  });
}
