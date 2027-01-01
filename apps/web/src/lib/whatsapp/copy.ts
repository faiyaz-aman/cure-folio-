import type { ReminderPreferences } from "@/lib/reminders/frequency";

export const WHATSAPP_NOT_LINKED_TEXT =
  "This WhatsApp number is not linked to a Carefolio account.\n\n" +
  "Open Carefolio → Settings → WhatsApp, tap “Connect WhatsApp”, and send the 6-digit code here as:\n" +
  "START 123456";

export const WHATSAPP_HELP_TEXT = `Carefolio WhatsApp commands:
• TODAY — today's medicine doses and status
• TAKEN [medicine or time] — mark a dose taken
• SNOOZE [minutes] — remind you again later (default 10)
• SKIP [medicine or time] — skip a dose
• SCHEDULE — your reminder times and active schedules
• MEDS — active medicines
• APPOINTMENTS — upcoming appointments
• SHARES — active Health Passport share links
• LABS — your lab report records
• TIMELINE — recent health record events
• SET EVENING 21:00 — change a daily reminder slot
• SET TIMEZONE Asia/Kolkata — change your time zone
• DELETE <medicine> — remove a medicine (asks for confirmation)

You can also send a prescription photo (JPEG/PNG), or ask in plain English/Hindi/Hinglish.
Reply STOP to stop WhatsApp messages.`;

export function maskPhone(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, "");
  if (digits.length <= 4) return `••••${digits}`;
  return `••••${digits.slice(-4)}`;
}

export function formatLocalTime(iso: string, timeZone: string): string {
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

export function formatLocalDateLabel(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatLocalDateTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatHHMM(time: string): string {
  return time.slice(0, 5);
}

export function welcomeMessage(firstName: string): string {
  return (
    `✅ WhatsApp connected to your Carefolio account${firstName ? ` (${firstName})` : ""}.\n` +
    "Send a prescription photo or type HELP to see what I can do."
  );
}

export function optedOutMessage(): string {
  return (
    "You have been unsubscribed from Carefolio WhatsApp messages. " +
    "Send START to re-enable them."
  );
}

export function optedInMessage(): string {
  return "WhatsApp messages are back on. Send HELP to see what you can do.";
}

export interface DraftMedicationLike {
  medication_name: string | null;
  strength_value: string | null;
  strength_unit: string | null;
  dose_value: string | null;
  dose_unit: string | null;
  frequency: string | null;
  duration_text: string | null;
  is_prn: boolean;
  flagged_fields?: string[] | null;
  confidence_tier?: string | null;
  ocr_confidence?: number | null;
}

function joinParts(parts: Array<string | null | undefined>, sep = " "): string {
  return parts.filter((p): p is string => Boolean(p && p.trim())).join(sep);
}

export function formatDraftMedicationLine(
  med: DraftMedicationLike,
  index: number,
): string {
  const name = med.medication_name?.trim() || "(name unclear)";
  const strength = joinParts([med.strength_value, med.strength_unit]);
  const dose = joinParts([med.dose_value, med.dose_unit]);
  const bits = [name];
  if (strength) bits.push(strength);
  const detail = joinParts(
    [
      dose ? `take ${dose}` : null,
      med.frequency,
      med.duration_text,
    ],
    " · ",
  );
  const flags = (med.flagged_fields ?? []).filter(Boolean);
  const warning =
    flags.length > 0
      ? ` ⚠️ check: ${flags.join(", ")}`
      : med.confidence_tier === "manual_check_required"
        ? " ⚠️ low confidence — please verify"
        : "";
  return `${index + 1}. ${joinParts([bits.join(" "), detail ? `— ${detail}` : null])}${warning}`;
}

export interface PrescriptionDraftMessageInput {
  patientName: string;
  hospitalName: string | null;
  doctorName: string | null;
  medications: DraftMedicationLike[];
  interactionNote?: string | null;
  baseUrl: string;
}

export function buildPrescriptionDraftMessage(
  input: PrescriptionDraftMessageInput,
): string {
  const headerBits = [
    input.patientName ? `Patient: ${input.patientName}` : null,
    input.hospitalName ? `Hospital: ${input.hospitalName}` : null,
    input.doctorName ? `Doctor: ${input.doctorName}` : null,
  ].filter((b): b is string => Boolean(b));

  const lines: string[] = [];
  lines.push(`🧾 I found ${input.medications.length} medicine${input.medications.length === 1 ? "" : "s"}:`);
  if (headerBits.length > 0) lines.push(headerBits.join(" · "));
  input.medications.forEach((med, idx) => {
    lines.push(formatDraftMedicationLine(med, idx));
  });
  if (input.interactionNote) lines.push(input.interactionNote);
  lines.push(
    "Reply CONFIRM to add these and create reminders, EDIT <number> <field> <value> (e.g. EDIT 1 frequency twice daily), or CANCEL.",
  );
  lines.push(`Review on web: ${input.baseUrl}/patient`);
  return lines.join("\n");
}

export function formatReminderPreferences(
  prefs: ReminderPreferences,
): string {
  return `Morning ${formatHHMM(prefs.morning)}, Afternoon ${formatHHMM(prefs.afternoon)}, Evening ${formatHHMM(prefs.evening)}, Bedtime ${formatHHMM(prefs.bedtime)}`;
}

export function formatShareStatus(share: {
  recipient_label: string | null;
  expires_at: string;
  revoked_at: string | null;
}): "active" | "revoked" | "expired" {
  if (share.revoked_at) return "revoked";
  if (new Date(share.expires_at).getTime() <= Date.now()) return "expired";
  return "active";
}

export const WHATSAPP_FALLBACK_MENU = `I couldn't understand that request. Try one of these:
1. TODAY - today's medicines and status
2. MEDS - active medicines
3. SCHEDULE - reminder times
4. HELP - full command list

You can also send a prescription photo or ask in plain English/Hindi/Hinglish.`;

export function shortHelpMenu(): string {
  return WHATSAPP_FALLBACK_MENU;
}
