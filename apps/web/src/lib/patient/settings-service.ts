import "server-only";

import { z } from "zod";
import {
  computeDueUtcForLocalTime,
  expandActiveReminderSchedules,
} from "@/lib/reminders/dispatcher";
import {
  normalizeReminderPreferences,
  reminderPreferencesSchema,
  resolveTimesFromFrequency,
  type ReminderPreferences,
} from "@/lib/reminders/frequency";
import { ianaTimezoneSchema } from "@/lib/schemas/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logWhatsAppAudit } from "@/lib/whatsapp/audit";

export const patientSettingsInputSchema = z.object({
  timezone: ianaTimezoneSchema.optional(),
  reminderPreferences: z
    .object({
      morning: z.string().optional(),
      afternoon: z.string().optional(),
      evening: z.string().optional(),
      bedtime: z.string().optional(),
    })
    .optional(),
});
export type PatientSettingsInput = z.infer<typeof patientSettingsInputSchema>;

export interface PatientSettingsResult {
  timezone: string;
  reminderPreferences: ReminderPreferences;
  updatedSchedules: number;
}

export class PatientSettingsError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "PatientSettingsError";
  }
}

function localDateKey(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function pickPreferences(
  current: ReminderPreferences,
  patch: PatientSettingsInput["reminderPreferences"],
): ReminderPreferences {
  if (!patch) return current;
  const merged = {
    morning: patch.morning ?? current.morning,
    afternoon: patch.afternoon ?? current.afternoon,
    evening: patch.evening ?? current.evening,
    bedtime: patch.bedtime ?? current.bedtime,
  };
  const parsed = reminderPreferencesSchema.safeParse(merged);
  if (!parsed.success) {
    throw new PatientSettingsError(
      parsed.error.issues[0]?.message ?? "Invalid reminder times.",
      400,
    );
  }
  return parsed.data;
}

/**
 * Shared "update timezone/reminder times and rebuild active schedules" logic
 * used by the web settings route, web assistant, and WhatsApp agent.
 */
export async function updatePatientSettings(
  userId: string,
  input: PatientSettingsInput,
  options?: { channel?: "whatsapp" | "web" | "web_assistant" },
): Promise<PatientSettingsResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    throw new PatientSettingsError(
      "Supabase server environment is not configured.",
      503,
    );
  }

  const parsed = patientSettingsInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new PatientSettingsError(
      parsed.error.issues[0]?.message ?? "Invalid settings.",
      400,
    );
  }

  const { data: profile, error: profileErr } = await admin
    .from("profiles")
    .select("timezone, reminder_preferences")
    .eq("id", userId)
    .maybeSingle();
  if (profileErr || !profile) {
    throw new PatientSettingsError("Profile not found.", 404);
  }

  const currentTimezone = (profile.timezone as string) || "UTC";
  const currentPrefs = normalizeReminderPreferences(profile.reminder_preferences);
  const nextTimezone = parsed.data.timezone ?? currentTimezone;
  const nextPrefs = pickPreferences(currentPrefs, parsed.data.reminderPreferences);

  const { error: saveErr } = await admin
    .from("profiles")
    .update({
      timezone: nextTimezone,
      reminder_preferences: nextPrefs,
    })
    .eq("id", userId);
  if (saveErr) {
    throw new PatientSettingsError(saveErr.message, 400);
  }

  let updatedSchedules = 0;
  const { data: patient } = await admin
    .from("patient_profiles")
    .select("id, home_org_id")
    .eq("user_id", userId)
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
    const todayInNewZone = localDateKey(nextTimezone);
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
            timezone: nextTimezone,
            ...(resolvedTimes.length > 0 ? { local_times: nextLocalTimes } : {}),
          })
          .eq("id", sched.id);

        // Pending instances can be regenerated safely; delivered rows have
        // immutable delivery records and must not be deleted.
        await admin
          .from("reminder_instances")
          .delete()
          .eq("schedule_id", sched.id)
          .eq("status", "pending");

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
              nextTimezone,
            ).toISOString();
            return new Date(inst.due_at as string).toISOString() !== expectedDueAt;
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

    await expandActiveReminderSchedules(7, patient.id as string);
    updatedSchedules = activeSchedules.length;
  }

  if (options?.channel) {
    const { data: patientOrg } = await admin
      .from("patient_profiles")
      .select("home_org_id")
      .eq("user_id", userId)
      .maybeSingle();
    await logWhatsAppAudit(admin, {
      userId,
      orgId: (patientOrg?.home_org_id as string | null) ?? null,
      action: "REMINDER_SETTINGS_UPDATED",
      targetType: "profile",
      targetId: userId,
      metadata: {
        channel: options.channel,
        timezone_changed: nextTimezone !== currentTimezone,
        slots_changed: Object.keys(nextPrefs).filter(
          (key) =>
            nextPrefs[key as keyof ReminderPreferences] !==
            currentPrefs[key as keyof ReminderPreferences],
        ),
        updated_schedules: updatedSchedules,
      },
    });
  }

  return {
    timezone: nextTimezone,
    reminderPreferences: nextPrefs,
    updatedSchedules,
  };
}
