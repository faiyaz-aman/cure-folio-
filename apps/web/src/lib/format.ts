/**
 * Time-zone-aware formatting helpers.
 * Always displays dates/times in the user's stored IANA time zone (never hardcoded PST).
 */
export function formatDateInZone(isoDate: string | Date, timeZone: string): string {
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

export function formatTimeInZone(isoDate: string | Date, timeZone: string): string {
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).format(date);
}

export function formatShortZoneName(isoDate: string | Date, timeZone: string): string {
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "short",
  }).formatToParts(date);
  return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}
