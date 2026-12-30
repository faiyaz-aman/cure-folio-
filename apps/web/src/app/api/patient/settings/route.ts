import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeDueUtcForLocalTime,
  expandActiveReminderSchedules,
} from "@/lib/reminders/dispatcher";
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

function localDateKey(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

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
        .select(
          "id, medication_id, local_times, timezone, medications(frequency, is_prn)",
        )
        .eq("patient_id", patient.id)
        .eq("status", "active");

      const activeSchedules = schedules ?? [];
      const todayInNewZone = localDateKey(parsed.data.timezone);
      const supersededAt = new Date().toISOString();

      await Promise.all(
        activeSchedules.map(async (sched) => {
          const medRel = Array.isArray(sched.medications)
            ? sched.medications[0]
            : sched.medications;
          const frequency =
            (medRel as { frequency?: string | null } | null)?.frequency ?? null;
          const isPrn = Boolean(
            (medRel as { is_prn?: boolean } | null)?.is_prn,
          );
          const resolvedTimes = sched.medication_id
            ? resolveTimesFromFrequency(frequency, isPrn, nextPrefs)
            : [];
          const existingTimes = Array.isArray(sched.local_times)
            ? (sched.local_times as string[])
            : [];
          const nextLocalTimes =
            resolvedTimes.length > 0
              ? resolvedTimes.map((t) => `${t}:00`)
              : existingTimes;

          await admin
            .from("reminder_schedules")
            .update({
              timezone: parsed.data.timezone,
              ...(resolvedTimes.length > 0
                ? { local_times: nextLocalTimes }
                : {}),
            })
            .eq("id", sched.id);

          // Pending instances have no delivery records yet, so they can be
          // deleted and regenerated with the new local times. Deleting only
          // `pending` is important: superseded/sent rows may be referenced by
          // immutable reminder_deliveries rows (ON DELETE RESTRICT).
          await admin
            .from("reminder_instances")
            .delete()
            .eq("schedule_id", sched.id)
            .eq("status", "pending");

          // Delivered/claimed instances cannot be deleted. Supersede any for
          // today or the future whose occurrence time no longer matches the
          // schedule's current local times/timezone, so stale times (e.g. the
          // old 02:33 row after changing to 03:09) disappear from the dashboard.
          const { data: keptInstances } = await admin
            .from("reminder_instances")
            .select("id, local_occurrence_key, due_at")
            .eq("schedule_id", sched.id)
            .in("status", ["claimed", "sent", "failed"]);

          const normalizedTimes = nextLocalTimes.map((t) => t.slice(0, 5));
          const staleIds = (keptInstances ?? [])
            .filter((inst) => {
              const occurrenceKey = String(inst.local_occurrence_key ?? "");
              const [datePart, timePart] = occurrenceKey.split("T");
              const hhmm = (timePart ?? "").slice(0, 5);
              if (!datePart || !hhmm) return false;
              if (datePart < todayInNewZone) return false;
              if (!normalizedTimes.includes(hhmm)) return true;

              const expectedDueAt = computeDueUtcForLocalTime(
                datePart,
                hhmm,
                parsed.data.timezone,
              ).toISOString();
              return (
                new Date(inst.due_at as string).toISOString() !== expectedDueAt
              );
            })
            .map((inst) => inst.id as string);

          if (staleIds.length > 0) {
            await admin
              .from("reminder_instances")
              .update({ status: "superseded", superseded_at: supersededAt })
              .in("id", staleIds);
          }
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
