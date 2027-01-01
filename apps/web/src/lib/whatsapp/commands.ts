import type { ReminderPreferences } from "@/lib/reminders/frequency";

export type ReminderSlot = keyof ReminderPreferences;

export type DeterministicCommand =
  | { type: "help" }
  | { type: "today" }
  | { type: "taken"; query: string | null }
  | { type: "snooze"; minutes: number }
  | { type: "skip"; query: string | null }
  | { type: "schedule" }
  | { type: "meds" }
  | { type: "appointments" }
  | { type: "shares" }
  | { type: "labs" }
  | { type: "timeline" }
  | { type: "metrics" }
  | { type: "set_time"; slot: ReminderSlot; time: string }
  | { type: "set_timezone"; timezone: string }
  | { type: "delete_medication"; query: string };

const SLOT_PATTERN = "(morning|afternoon|evening|bedtime|night)";

function normalizeSlot(raw: string): ReminderSlot {
  const lower = raw.toLowerCase();
  if (lower === "night") return "bedtime";
  return lower as ReminderSlot;
}

/**
 * Parse flexible time expressions into 24-hour HH:MM.
 * Supports 24h ("21:00", "9:05") and 12h ("9 pm", "10:30 p.m.").
 */
export function parseTimeExpression(input: string): string | null {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");

  // 12-hour with am/pm
  const twelve = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (twelve) {
    let hour = Number(twelve[1]);
    const minute = Number(twelve[2] ?? "0");
    const meridiem = twelve[3];
    if (!Number.isInteger(hour) || hour < 1 || hour > 12) return null;
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (meridiem === "pm" && hour !== 12) hour += 12;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  // 24-hour HH:MM
  const twentyFour = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFour) {
    const hour = Number(twentyFour[1]);
    const minute = Number(twentyFour[2]);
    if (hour > 23 || minute > 59) return null;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  // Bare hour (e.g. "21")
  const bare = cleaned.match(/^(\d{1,2})$/);
  if (bare) {
    const hour = Number(bare[1]);
    if (hour > 23) return null;
    return `${String(hour).padStart(2, "0")}:00`;
  }

  return null;
}

/**
 * Deterministic keyword/command parser. Returns null when the message should
 * be handed to the Gemini tool-calling agent.
 */
export function parseDeterministicCommand(
  input: string,
): DeterministicCommand | null {
  const text = input.trim().replace(/\s+/g, " ");
  if (!text) return null;

  const upper = text.toUpperCase();

  if (upper === "HELP" || upper === "?") return { type: "help" };
  if (
    upper === "TODAY" ||
    upper === "TODAY'S MEDICINES" ||
    upper === "TODAYS MEDICINES" ||
    upper === "TODAY MEDS" ||
    upper === "TODAY'S MEDS" ||
    /^WHAT(?:'S| IS| DO I HAVE)? (?:MY )?(?:MEDICINES?|MEDS|DOSES?)(?: TODAY| DUE TODAY)?\??$/i.test(
      text,
    ) ||
    /^WHAT DO I HAVE TODAY\??$/i.test(text)
  ) {
    return { type: "today" };
  }

  const taken = text.match(/^TAKEN(?:\s+(.+))?$/i);
  if (taken) return { type: "taken", query: taken[1]?.trim() || null };

  const snooze = text.match(/^(?:SNOOZE|SNOWZE)(?:\s+(\d{1,3}))?$/i);
  if (snooze) {
    const minutes = Number(snooze[1] ?? "10");
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 240) return null;
    return { type: "snooze", minutes };
  }

  const skip = text.match(/^SKIP(?:\s+(.+))?$/i);
  if (skip) return { type: "skip", query: skip[1]?.trim() || null };

  if (upper === "SCHEDULE" || upper === "MY SCHEDULE") {
    return { type: "schedule" };
  }
  if (
    upper === "MEDS" ||
    upper === "MEDICINES" ||
    upper === "MEDICATIONS" ||
    upper === "MEDICINE LIST" ||
    upper === "MEDICATION LIST"
  ) {
    return { type: "meds" };
  }
  if (upper === "APPOINTMENTS" || upper === "APPOINTMENT") {
    return { type: "appointments" };
  }
  if (upper === "SHARES" || upper === "SHARE LINKS") {
    return { type: "shares" };
  }
  if (upper === "LABS" || upper === "LAB REPORTS" || upper === "LABORATORY REPORTS") {
    return { type: "labs" };
  }
  if (upper === "TIMELINE") return { type: "timeline" };
  if (upper === "METRICS" || upper === "HEALTH METRICS" || upper === "HEALTH") {
    return { type: "metrics" };
  }

  const setTimezone = text.match(/^(?:SET\s+TIMEZONE|TIMEZONE)\s+(\S.+)$/i);
  if (setTimezone) {
    return { type: "set_timezone", timezone: setTimezone[1]!.trim() };
  }

  const setTime = text.match(
    new RegExp(`^SET\\s+${SLOT_PATTERN}\\s+(.+)$`, "i"),
  );
  if (setTime) {
    const parsed = parseTimeExpression(setTime[2]!);
    if (parsed) {
      return {
        type: "set_time",
        slot: normalizeSlot(setTime[1]!),
        time: parsed,
      };
    }
  }

  // Natural-language slot change without requiring Gemini for common phrasings:
  // "move my evening reminder to 9 pm", "shift my night medicine to 10:30 pm"
  const moveTime = text.match(
    new RegExp(
      `^(?:change|move|shift|update|set)\\s+(?:my\\s+)?${SLOT_PATTERN}(?:\\s+(?:medicine|med|reminder|dose))?(?:\\s+time)?\\s+to\\s+(.+)$`,
      "i",
    ),
  );
  if (moveTime) {
    const parsed = parseTimeExpression(moveTime[2]!);
    if (parsed) {
      return {
        type: "set_time",
        slot: normalizeSlot(moveTime[1]!),
        time: parsed,
      };
    }
  }

  const deleteMed = text.match(/^DELETE(?:\s+(.+))?$/i);
  if (deleteMed) {
    return {
      type: "delete_medication",
      query: deleteMed[1]?.trim() || "",
    };
  }

  return null;
}
