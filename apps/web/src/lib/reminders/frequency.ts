import { z } from "zod";

const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format");

export const reminderPreferencesSchema = z.object({
  morning: hhmmSchema.default("08:00"),
  afternoon: hhmmSchema.default("14:00"),
  evening: hhmmSchema.default("20:00"),
  bedtime: hhmmSchema.default("22:00"),
});

export type ReminderPreferences = z.infer<typeof reminderPreferencesSchema>;

export const DEFAULT_REMINDER_PREFERENCES: ReminderPreferences = {
  morning: "08:00",
  afternoon: "14:00",
  evening: "20:00",
  bedtime: "22:00",
};

export function normalizeReminderPreferences(raw: unknown): ReminderPreferences {
  const parsed = reminderPreferencesSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return { ...DEFAULT_REMINDER_PREFERENCES };
}

/**
 * Maps a medication's frequency string and PRN flag to deterministic 24-hour local dose times
 * using the patient's configured reminder_preferences.
 * Never assigns fixed times for PRN ("as needed") medications.
 */
export function resolveTimesFromFrequency(
  frequency: string | null | undefined,
  isPrn: boolean,
  prefs: ReminderPreferences = DEFAULT_REMINDER_PREFERENCES,
): string[] {
  if (isPrn) return [];
  const f = (frequency ?? "").trim().toLowerCase();
  if (!f) return [prefs.morning];
  if (f.includes("as needed") || f.includes("prn") || f.includes("sos")) {
    return [];
  }

  // Indian shorthand or explicit patterns like 1-0-1, 1-1-1, 0-0-1, 1-0-0
  const shorthand = f.match(/\b([01])\s*[-–]\s*([01])\s*[-–]\s*([01])\b/);
  if (shorthand) {
    const times: string[] = [];
    if (shorthand[1] === "1") times.push(prefs.morning);
    if (shorthand[2] === "1") times.push(prefs.afternoon);
    if (shorthand[3] === "1") times.push(prefs.evening);
    return times.length > 0 ? Array.from(new Set(times)) : [prefs.morning];
  }

  if (
    f.includes("four times") ||
    f.includes("4 times") ||
    f.includes("qid") ||
    f.includes("every 6 hours")
  ) {
    return Array.from(new Set([prefs.morning, prefs.afternoon, prefs.evening, prefs.bedtime]));
  }

  if (
    f.includes("three times") ||
    f.includes("3 times") ||
    f.includes("tid") ||
    f.includes("tds") ||
    f.includes("every 8 hours")
  ) {
    return Array.from(new Set([prefs.morning, prefs.afternoon, prefs.evening]));
  }

  if (
    f.includes("twice") ||
    f.includes("2 times") ||
    f.includes("bid") ||
    f.includes("bd") ||
    f.includes("every 12 hours")
  ) {
    return Array.from(new Set([prefs.morning, prefs.evening]));
  }

  if (
    f.includes("bedtime") ||
    f.includes("night") ||
    f.includes("hs") ||
    f.includes("evening")
  ) {
    return [prefs.bedtime];
  }

  if (f.includes("afternoon") || f.includes("noon")) {
    return [prefs.afternoon];
  }

  return [prefs.morning];
}
