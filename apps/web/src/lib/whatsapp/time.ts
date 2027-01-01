import { computeDueUtcForLocalTime } from "@/lib/reminders/dispatcher";

/** Calendar date key (YYYY-MM-DD) in a given IANA timezone. */
export function getLocalDateKey(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== "literal") map[part.type] = part.value;
    }
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days))
    .toISOString()
    .slice(0, 10);
}

/** UTC ISO bounds for "today" in the patient's local timezone. */
export function getLocalDayRangeIso(
  timeZone: string,
  now: Date = new Date(),
): { todayKey: string; tomorrowKey: string; startIso: string; endIso: string } {
  const todayKey = getLocalDateKey(now, timeZone);
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  return {
    todayKey,
    tomorrowKey,
    startIso: computeDueUtcForLocalTime(todayKey, "00:00", timeZone).toISOString(),
    endIso: computeDueUtcForLocalTime(tomorrowKey, "00:00", timeZone).toISOString(),
  };
}

/** 24-hour HH:MM in a given timezone. */
export function getLocalTimeHHMM(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== "literal") map[part.type] = part.value;
    }
    const hour = map.hour === "24" ? "00" : map.hour;
    return `${hour}:${map.minute}`;
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

/**
 * Parse a Postgres tstzrange representation returned by PostgREST, e.g.
 * `["2027-01-01 10:00:00+00","2027-01-01 10:30:00+00")`, or the raw string form.
 */
export function parseTstzRange(
  range: unknown,
): { start: string; end: string } | null {
  if (Array.isArray(range) && range.length >= 2) {
    const start = toIsoOrNull(range[0]);
    const end = toIsoOrNull(range[1]);
    return start && end ? { start, end } : null;
  }
  if (typeof range !== "string") return null;
  const trimmed = range.trim();
  if (trimmed.length < 4) return null;
  const inner = trimmed.slice(1, -1);
  const parts = inner.split(",");
  if (parts.length !== 2) return null;
  const start = toIsoOrNull(parts[0]);
  const end = toIsoOrNull(parts[1]);
  return start && end ? { start, end } : null;
}

function toIsoOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/^"|"$/g, "");
  if (!cleaned) return null;
  const date = new Date(cleaned);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
