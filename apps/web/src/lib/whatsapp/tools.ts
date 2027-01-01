import "server-only";

import { z } from "zod";
import {
  cancelAppointment,
  checkInteractions,
  createAppointment,
  createPassportShareLink,
  createManualMedication,
  deleteMedication,
  getHealthMetricsSummary,
  getMedicationList,
  getReminderSchedule,
  getTimelineSummary,
  getTodayDoses,
  getUpcomingAppointments,
  listLabReports,
  listPassportShares,
  markDoseTaken,
  revokePassportShare,
  setPatientTimezone,
  skipDose,
  snoozeDose,
  updateMedication,
  updateReminderTimes,
  type AppointmentSummary,
  type MedicationSummary,
  type PatientToolContext,
  type ShareSummary,
  type TodayDose,
} from "@/lib/patient/assistant-tools";
import {
  confirmPrescriptionDraft,
  getDraftPrescriptionForUser,
} from "@/lib/patient/prescription-draft-service";
import type { ReminderPreferences } from "@/lib/reminders/frequency";
import { getAppBaseUrl } from "@/lib/app-url";
import { formatLocalDateTime } from "./copy";

export interface WhatsAppToolContext extends PatientToolContext {
  identityId: string | null;
}

export type WhatsAppToolResult = {
  ok: boolean;
  message: string;
  requiresConfirmation?: boolean;
  pendingAction?: PendingAction;
  confirmationPrompt?: string;
  data?: Record<string, unknown>;
};

export type PendingAction =
  | {
      type: "update_reminder_times";
      patch: Partial<ReminderPreferences>;
    }
  | { type: "set_timezone"; timezone: string }
  | {
      type: "create_share";
      input: {
        recipientLabel?: string;
        expiresInHours?: number;
        includePrescriptions?: boolean;
        includeLabReports?: boolean;
        includeMedications?: boolean;
      };
      label: string;
      hours: number;
    }
  | { type: "revoke_share"; shareId: string; label: string }
  | {
      type: "update_medication";
      input: {
        medicationId: string;
        medicationName?: string;
        strengthValue?: string | null;
        strengthUnit?: string | null;
        doseValue?: string | null;
        doseUnit?: string | null;
        route?: string | null;
        frequency?: string | null;
        durationText?: string | null;
        originalDirections?: string | null;
        isPrn?: boolean;
      };
      name: string;
    }
  | { type: "delete_medication"; medicationId: string; name: string }
  | {
      type: "create_appointment";
      input: {
        startsAtIso: string;
        endsAtIso: string;
        roomLabel?: string;
        clinicianUserId?: string;
      };
      label: string;
      startsAtLabel: string;
    }
  | {
      type: "cancel_appointment";
      appointmentId: string;
      label: string;
      startsAtLabel: string;
    }
  | { type: "confirm_prescription"; prescriptionId: string };

function toolOptions(ctx: WhatsAppToolContext) {
  return { channel: "whatsapp" as const, identityId: ctx.identityId };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error.";
}

function normalizeName(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function doseSummary(dose: TodayDose): Record<string, unknown> {
  return {
    instanceId: dose.instanceId,
    medicationName: dose.medicationName,
    strength: dose.strength,
    dose: dose.dose,
    localTime: dose.localTime,
    dueAt: dose.dueAt,
    taken: Boolean(dose.takenAt),
    skipped: Boolean(dose.skippedAt),
  };
}

function medSummary(med: MedicationSummary): Record<string, unknown> {
  return {
    id: med.id,
    medicationName: med.medicationName,
    strength: med.strength,
    dose: med.dose,
    frequency: med.frequency,
    durationText: med.durationText,
    isPrn: med.isPrn,
  };
}

function shareSummary(share: ShareSummary): Record<string, unknown> {
  return {
    id: share.id,
    recipientLabel: share.recipientLabel,
    status: share.status,
    expiresAt: share.expiresAt,
    shareUrl: share.shareUrl,
  };
}

function appointmentSummary(appt: AppointmentSummary): Record<string, unknown> {
  return {
    id: appt.id,
    roomLabel: appt.roomLabel,
    status: appt.status,
    startsAt: appt.startsAt,
    endsAt: appt.endsAt,
  };
}

async function resolveMedicationByName(
  ctx: WhatsAppToolContext,
  query: string,
): Promise<
  | { ok: true; medication: MedicationSummary }
  | { ok: false; message: string }
> {
  const q = normalizeName(query);
  if (!q) {
    return { ok: false, message: "Which medicine did you mean?" };
  }
  const meds = await getMedicationList(ctx);
  const exact = meds.filter((m) => normalizeName(m.medicationName) === q);
  const partial =
    exact.length > 0
      ? exact
      : meds.filter((m) => normalizeName(m.medicationName).includes(q));
  if (partial.length === 0) {
    return { ok: false, message: `No active medicine matches "${query}".` };
  }
  if (partial.length > 1) {
    return {
      ok: false,
      message: `More than one medicine matches "${query}": ${partial
        .slice(0, 5)
        .map((m) => m.medicationName)
        .join(", ")}. Please be more specific.`,
    };
  }
  return { ok: true, medication: partial[0]! };
}

const shareInputSchema = z.object({
  recipientLabel: z.string().trim().max(120).optional(),
  expiresInHours: z.number().min(1).max(720).optional(),
  includePrescriptions: z.boolean().optional(),
  includeLabReports: z.boolean().optional(),
  includeMedications: z.boolean().optional(),
});

const medicationUpdateToolSchema = z
  .object({
    medicationId: z.string().uuid().optional(),
    medicationName: z.string().trim().max(200).optional(),
    newMedicationName: z.string().trim().min(1).max(200).optional(),
    strengthValue: z.string().trim().nullable().optional(),
    strengthUnit: z.string().trim().nullable().optional(),
    doseValue: z.string().trim().nullable().optional(),
    doseUnit: z.string().trim().nullable().optional(),
    route: z.string().trim().nullable().optional(),
    frequency: z.string().trim().nullable().optional(),
    durationText: z.string().trim().nullable().optional(),
    originalDirections: z.string().trim().nullable().optional(),
    isPrn: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.newMedicationName !== undefined ||
      v.strengthValue !== undefined ||
      v.strengthUnit !== undefined ||
      v.doseValue !== undefined ||
      v.doseUnit !== undefined ||
      v.route !== undefined ||
      v.frequency !== undefined ||
      v.durationText !== undefined ||
      v.originalDirections !== undefined ||
      v.isPrn !== undefined,
    "Specify at least one field to update.",
  );

const appointmentInputSchema = z.object({
  startsAtIso: z.string().datetime(),
  endsAtIso: z.string().datetime(),
  roomLabel: z.string().trim().max(120).optional(),
  clinicianUserId: z.string().uuid().optional(),
});

export async function executeWhatsAppTool(
  ctx: WhatsAppToolContext,
  name: string,
  rawArgs: Record<string, unknown>,
): Promise<WhatsAppToolResult> {
  const options = toolOptions(ctx);
  try {
    switch (name) {
      case "get_today_medications": {
        const doses = await getTodayDoses(ctx);
        return {
          ok: true,
          message:
            doses.length === 0
              ? "No scheduled medicine doses for today."
              : `${doses.length} scheduled dose(s) today.`,
          data: { timezone: ctx.timezone, doses: doses.map(doseSummary) },
        };
      }

      case "get_medication_list": {
        const meds = await getMedicationList(ctx);
        return {
          ok: true,
          message:
            meds.length === 0
              ? "No active medicines recorded."
              : `${meds.length} active medicine(s).`,
          data: { medications: meds.map(medSummary) },
        };
      }

      case "get_reminder_schedule": {
        const schedule = await getReminderSchedule(ctx);
        return {
          ok: true,
          message: "Loaded reminder schedule.",
          data: {
            timezone: schedule.timezone,
            reminderPreferences: schedule.reminderPreferences,
            schedules: schedule.schedules,
          },
        };
      }

      case "get_upcoming_appointments": {
        const appts = await getUpcomingAppointments(ctx);
        return {
          ok: true,
          message:
            appts.length === 0
              ? "No upcoming appointments."
              : `${appts.length} upcoming appointment(s).`,
          data: { appointments: appts.map(appointmentSummary) },
        };
      }

      case "list_share_links": {
        const shares = await listPassportShares(ctx);
        return {
          ok: true,
          message:
            shares.length === 0
              ? "No Health Passport share links."
              : `${shares.length} share link(s).`,
          data: { shares: shares.map(shareSummary) },
        };
      }

      case "check_medication_interactions": {
        const result = await checkInteractions(ctx);
        return {
          ok: true,
          message:
            result.status === "potential_interaction_found"
              ? "Potential interactions found in the reviewed dataset."
              : result.status === "no_match_in_dataset"
                ? "No matching interactions found in the reviewed dataset."
                : "Interaction check could not fully verify all medicines.",
          data: {
            enabled: result.enabled,
            status: result.status,
            matches: result.matches ?? [],
            message: result.message ?? null,
          },
        };
      }

      case "get_timeline_summary": {
        const events = await getTimelineSummary(ctx);
        return {
          ok: true,
          message: events.length === 0 ? "No recent health events." : "Recent health events.",
          data: { events },
        };
      }

      case "get_health_metrics_summary": {
        const metrics = await getHealthMetricsSummary(ctx);
        return {
          ok: true,
          message: "Loaded recent health metrics.",
          data: metrics as unknown as Record<string, unknown>,
        };
      }

      case "list_lab_reports": {
        const reports = await listLabReports(ctx);
        return {
          ok: true,
          message:
            reports.length === 0
              ? "No lab reports recorded."
              : `${reports.length} lab report(s).`,
          data: { labReports: reports },
        };
      }

      case "mark_dose_taken": {
        const parsed = z
          .object({
            medicationName: z.string().trim().max(120).optional(),
            instanceId: z.string().uuid().optional(),
          })
          .safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Invalid dose request." };
        }
        const result = await markDoseTaken(
          ctx,
          {
            instanceId: parsed.data.instanceId,
            query: parsed.data.medicationName,
          },
          options,
        );
        return {
          ok: result.ok,
          message: result.message,
          data: {
            dose: result.dose ? doseSummary(result.dose) : null,
            candidates: result.candidates?.map(doseSummary) ?? [],
            reason: result.reason ?? null,
          },
        };
      }

      case "snooze_reminder": {
        const parsed = z
          .object({
            minutes: z.number().int().min(1).max(240).optional(),
            medicationName: z.string().trim().max(120).optional(),
            instanceId: z.string().uuid().optional(),
          })
          .safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Snooze minutes must be between 1 and 240." };
        }
        const result = await snoozeDose(
          ctx,
          {
            minutes: parsed.data.minutes ?? 10,
            query: parsed.data.medicationName,
            instanceId: parsed.data.instanceId,
          },
          options,
        );
        return {
          ok: result.ok,
          message: result.message,
          data: {
            minutes: result.minutes ?? null,
            untilIso: result.untilIso ?? null,
            untilLocalTime: result.untilLocalTime ?? null,
            reason: result.reason ?? null,
            candidates: result.candidates?.map(doseSummary) ?? [],
          },
        };
      }

      case "skip_dose": {
        const parsed = z
          .object({
            medicationName: z.string().trim().max(120).optional(),
            instanceId: z.string().uuid().optional(),
          })
          .safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Invalid skip request." };
        }
        const result = await skipDose(
          ctx,
          {
            instanceId: parsed.data.instanceId,
            query: parsed.data.medicationName,
          },
          options,
        );
        return {
          ok: result.ok,
          message: result.message,
          data: {
            dose: result.dose ? doseSummary(result.dose) : null,
            candidates: result.candidates?.map(doseSummary) ?? [],
            reason: result.reason ?? null,
          },
        };
      }

      case "update_reminder_times": {
        const parsed = z
          .object({
            morning: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
            afternoon: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
            evening: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
            bedtime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
          })
          .refine(
            (v) => Object.values(v).some((x) => typeof x === "string"),
            "Provide at least one valid 24-hour time (e.g. 21:00).",
          )
          .safeParse(rawArgs);
        if (!parsed.success) {
          return {
            ok: false,
            message: "Provide at least one valid 24-hour time (e.g. 21:00).",
          };
        }
        const patch = parsed.data;
        const changes = Object.entries(patch)
          .map(
            ([slot, time]) =>
              `${slot} ${ctx.reminderPreferences[slot as keyof ReminderPreferences]} -> ${time}`,
          )
          .join(", ");
        const pending: PendingAction = {
          type: "update_reminder_times",
          patch,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt:
            `Update reminder time (${changes}) and rebuild active schedules? ` +
            "Reply YES to confirm or CANCEL.",
        };
      }

      case "set_timezone": {
        const parsed = z.object({ timezone: z.string().trim().min(1) }).safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Provide an IANA time zone, e.g. Asia/Kolkata." };
        }
        const pending: PendingAction = {
          type: "set_timezone",
          timezone: parsed.data.timezone,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt:
            `Change your time zone from ${ctx.timezone} to ${parsed.data.timezone} ` +
            "and rebuild active schedules? Reply YES to confirm or CANCEL.",
        };
      }

      case "create_passport_share_link": {
        const parsed = shareInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            ok: false,
            message: parsed.error.issues[0]?.message ?? "Invalid share request.",
          };
        }
        const label = parsed.data.recipientLabel?.trim() || "Visiting clinician";
        const hours = Math.min(Math.max(parsed.data.expiresInHours ?? 24, 1), 720);
        const pending: PendingAction = {
          type: "create_share",
          input: parsed.data,
          label,
          hours,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt:
            `Create a Health Passport link for "${label}", valid ${hours} hours, ` +
            "including prescriptions, lab reports, and medications? Reply YES or CANCEL.",
        };
      }

      case "revoke_share_link": {
        const parsed = z
          .object({
            shareId: z.string().uuid().optional(),
            recipientLabel: z.string().trim().max(120).optional(),
          })
          .safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Provide a share id or recipient name." };
        }
        const shares = await listPassportShares(ctx);
        const active = shares.filter((s) => s.status === "active");
        let match: ShareSummary | undefined;
        if (parsed.data.shareId) {
          match = active.find((s) => s.id === parsed.data.shareId);
        } else if (parsed.data.recipientLabel) {
          const q = parsed.data.recipientLabel.toLowerCase();
          const matches = active.filter((s) =>
            s.recipientLabel.toLowerCase().includes(q),
          );
          if (matches.length > 1) {
            return {
              ok: false,
              message: `More than one active share matches "${parsed.data.recipientLabel}". Use the share id.`,
              data: { shares: matches.map(shareSummary) },
            };
          }
          match = matches[0];
        }
        if (!match) {
          return {
            ok: false,
            message: "No matching active share link found.",
            data: { shares: active.map(shareSummary) },
          };
        }
        const pending: PendingAction = {
          type: "revoke_share",
          shareId: match.id,
          label: match.recipientLabel,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt: `Revoke the Health Passport link shared with "${match.recipientLabel}"? Reply YES or CANCEL.`,
        };
      }

      case "update_medication": {
        const parsed = medicationUpdateToolSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            ok: false,
            message:
              parsed.error.issues[0]?.message ?? "Invalid medication update.",
          };
        }
        const input = parsed.data;
        let target: MedicationSummary | undefined;
        if (input.medicationId) {
          const meds = await getMedicationList(ctx);
          target = meds.find((m) => m.id === input.medicationId);
          if (!target) return { ok: false, message: "Medication not found." };
        } else if (input.medicationName) {
          const resolved = await resolveMedicationByName(ctx, input.medicationName);
          if (!resolved.ok) return { ok: false, message: resolved.message };
          target = resolved.medication;
        } else {
          return { ok: false, message: "Which medicine should be updated?" };
        }
        const pendingInput = {
          medicationId: target.id,
          ...(input.newMedicationName !== undefined
            ? { medicationName: input.newMedicationName }
            : {}),
          ...(input.strengthValue !== undefined
            ? { strengthValue: input.strengthValue }
            : {}),
          ...(input.strengthUnit !== undefined
            ? { strengthUnit: input.strengthUnit }
            : {}),
          ...(input.doseValue !== undefined ? { doseValue: input.doseValue } : {}),
          ...(input.doseUnit !== undefined ? { doseUnit: input.doseUnit } : {}),
          ...(input.route !== undefined ? { route: input.route } : {}),
          ...(input.frequency !== undefined
            ? { frequency: input.frequency }
            : {}),
          ...(input.durationText !== undefined
            ? { durationText: input.durationText }
            : {}),
          ...(input.originalDirections !== undefined
            ? { originalDirections: input.originalDirections }
            : {}),
          ...(input.isPrn !== undefined ? { isPrn: input.isPrn } : {}),
        };
        const changed = Object.entries(pendingInput)
          .filter(([key]) => key !== "medicationId")
          .map(([key, value]) => `${key}: ${String(value)}`)
          .join(", ");
        const pending: PendingAction = {
          type: "update_medication",
          input: pendingInput,
          name: pendingInput.medicationName ?? target.medicationName,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt:
            `Update ${target.medicationName} (${changed})? This may rebuild reminder schedules. Reply YES or CANCEL.`,
        };
      }

      case "delete_medication": {
        const parsed = z
          .object({
            medicationId: z.string().uuid().optional(),
            medicationName: z.string().trim().max(200).optional(),
          })
          .safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Which medicine should be deleted?" };
        }
        let target: MedicationSummary | undefined;
        if (parsed.data.medicationId) {
          const meds = await getMedicationList(ctx);
          target = meds.find((m) => m.id === parsed.data.medicationId);
          if (!target) return { ok: false, message: "Medication not found." };
        } else if (parsed.data.medicationName) {
          const resolved = await resolveMedicationByName(
            ctx,
            parsed.data.medicationName,
          );
          if (!resolved.ok) return { ok: false, message: resolved.message };
          target = resolved.medication;
        } else {
          return { ok: false, message: "Which medicine should be deleted?" };
        }
        const pending: PendingAction = {
          type: "delete_medication",
          medicationId: target.id,
          name: target.medicationName,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt: `Remove ${target.medicationName} from your active medicines and stop its reminders? Reply YES or CANCEL.`,
        };
      }

      case "create_appointment": {
        const parsed = appointmentInputSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            ok: false,
            message:
              parsed.error.issues[0]?.message ?? "Invalid appointment request.",
          };
        }
        if (new Date(parsed.data.startsAtIso) >= new Date(parsed.data.endsAtIso)) {
          return { ok: false, message: "Appointment end time must be after start time." };
        }
        const label =
          parsed.data.roomLabel?.trim() || "Clinic appointment";
        const startsAtLabel = formatLocalDateTime(
          parsed.data.startsAtIso,
          ctx.timezone,
        );
        const pending: PendingAction = {
          type: "create_appointment",
          input: parsed.data,
          label,
          startsAtLabel,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt:
            `Book "${label}" on ${startsAtLabel} (${ctx.timezone})? Reply YES or CANCEL.`,
        };
      }

      case "cancel_appointment": {
        const parsed = z.object({ appointmentId: z.string().uuid() }).safeParse(rawArgs);
        if (!parsed.success) {
          return { ok: false, message: "Which appointment should be cancelled?" };
        }
        const appts = await getUpcomingAppointments(ctx);
        const appt = appts.find((a) => a.id === parsed.data.appointmentId);
        if (!appt) {
          return {
            ok: false,
            message: "Upcoming appointment not found.",
            data: { appointments: appts.map(appointmentSummary) },
          };
        }
        const startsAtLabel = formatLocalDateTime(appt.startsAt, ctx.timezone);
        const pending: PendingAction = {
          type: "cancel_appointment",
          appointmentId: appt.id,
          label: appt.roomLabel || "Clinic appointment",
          startsAtLabel,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt: `Cancel "${pending.label}" on ${startsAtLabel}? Reply YES or CANCEL.`,
        };
      }

      case "confirm_prescription_draft": {
        const parsed = z
          .object({ prescriptionId: z.string().uuid().optional() })
          .safeParse(rawArgs);
        const prescriptionId = parsed.success ? parsed.data.prescriptionId : undefined;
        if (!prescriptionId) {
          return {
            ok: false,
            message:
              "Reply CONFIRM to the latest prescription summary message to add those medicines.",
          };
        }
        const { prescription } = await getDraftPrescriptionForUser(
          ctx.userId,
          prescriptionId,
        );
        if (!prescription) {
          return { ok: false, message: "Prescription draft not found." };
        }
        const pending: PendingAction = {
          type: "confirm_prescription",
          prescriptionId,
        };
        return {
          ok: true,
          message: "Confirmation required.",
          requiresConfirmation: true,
          pendingAction: pending,
          confirmationPrompt:
            "Add the extracted medicines and create reminder schedules? Reply YES or CANCEL.",
        };
      }

      case "cancel_prescription_draft": {
        return {
          ok: true,
          message:
            "Okay, cancelled the prescription draft review. The scan is still in your records as a draft and you can review it on the website.",
          data: { cancelled: true },
        };
      }

      case "start_prescription_upload": {
        return {
          ok: true,
          message:
            "Send a clear photo of the prescription as an image attachment (JPEG/PNG).",
        };
      }

      case "add_manual_medication": {
        const parsed = z
          .object({
            medicationName: z.string().trim().min(1).max(200),
            strengthValue: z.string().trim().nullable().optional(),
            strengthUnit: z.string().trim().nullable().optional(),
            doseValue: z.string().trim().nullable().optional(),
            doseUnit: z.string().trim().nullable().optional(),
            frequency: z.string().trim().nullable().optional(),
            durationText: z.string().trim().nullable().optional(),
            isPrn: z.boolean().optional(),
          })
          .safeParse(rawArgs);
        if (!parsed.success) {
          return {
            ok: false,
            message:
              parsed.error.issues[0]?.message ??
              "Provide medicine name plus strength/frequency if known.",
          };
        }
        // Manual medicine creation is immediate: it is a low-risk record entry
        // that still goes through the same doctor/pharmacist guidance in replies.
        const result = await createManualMedication(ctx, parsed.data, options);
        return {
          ok: result.ok,
          message: result.ok
            ? "Medicine recorded. Confirm details with your doctor or pharmacist."
            : result.message,
          data: {
            prescriptionId: result.prescriptionId ?? null,
            medicationId: result.medicationId ?? null,
            localTimes: result.localTimes ?? [],
          },
        };
      }

      default:
        return { ok: false, message: "Unsupported action." };
    }
  } catch (err) {
    console.error("[whatsapp] tool failed", {
      tool: name,
      error: errorMessage(err),
    });
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

/**
 * Execute a previously confirmed pending action. Called only after the user
 * replies YES to the confirmation stored in conversation state.
 */
export async function executeConfirmedAction(
  ctx: WhatsAppToolContext,
  action: PendingAction,
): Promise<WhatsAppToolResult> {
  const options = toolOptions(ctx);
  try {
    switch (action.type) {
      case "update_reminder_times": {
        const result = await updateReminderTimes(
          ctx.userId,
          action.patch,
          options,
        );
        if (!result.ok) return { ok: false, message: result.message };
        const entries = Object.entries(action.patch)
          .map(([slot, time]) => `${slot} ${time}`)
          .join(", ");
        const prefs = result.reminderPreferences;
        const summary = prefs
          ? `Morning ${prefs.morning}, Afternoon ${prefs.afternoon}, Evening ${prefs.evening}, Bedtime ${prefs.bedtime}`
          : entries;
        const rebuilt = result.updatedSchedules
          ? ` Updated ${result.updatedSchedules} active medication schedule(s).`
          : "";
        return {
          ok: true,
          message: `Updated reminder time: ${summary} (${result.timezone ?? ctx.timezone}).${rebuilt}`,
        };
      }

      case "set_timezone": {
        const result = await setPatientTimezone(
          ctx.userId,
          action.timezone,
          options,
        );
        if (!result.ok) return { ok: false, message: result.message };
        const rebuilt = result.updatedSchedules
          ? ` Updated ${result.updatedSchedules} active medication schedule(s).`
          : "";
        return {
          ok: true,
          message: `Time zone changed to ${result.timezone ?? action.timezone}.${rebuilt}`,
        };
      }

      case "create_share": {
        const result = await createPassportShareLink(
          ctx,
          action.input,
          options,
        );
        if (!result.ok || !result.shareUrl || !result.expiresAt) {
          return { ok: false, message: result.message };
        }
        return {
          ok: true,
          message:
            `Health Passport link for ${result.recipientLabel ?? action.label} (expires ${formatLocalDateTime(result.expiresAt, ctx.timezone)}):\n` +
            `${result.shareUrl}\n` +
            "Keep this link private — anyone with it can view the shared records.",
          data: {
            shareId: result.shareId ?? null,
            shareUrl: result.shareUrl,
            expiresAt: result.expiresAt,
          },
        };
      }

      case "revoke_share": {
        const result = await revokePassportShare(ctx, action.shareId, options);
        if (!result.ok) return { ok: false, message: result.message };
        return {
          ok: true,
          message: `Revoked the share link for ${result.recipientLabel ?? action.label}.`,
        };
      }

      case "update_medication": {
        const result = await updateMedication(ctx, action.input, options);
        if (!result.ok) return { ok: false, message: result.message };
        const rebuilt = result.remindersRebuilt
          ? " Reminder schedules were rebuilt."
          : "";
        return {
          ok: true,
          message: `Updated ${result.name ?? action.name}.${rebuilt}`,
        };
      }

      case "delete_medication": {
        const result = await deleteMedication(ctx, action.medicationId, options);
        if (!result.ok) return { ok: false, message: result.message };
        return {
          ok: true,
          message: `Removed ${result.name ?? action.name} and stopped its reminders.`,
        };
      }

      case "create_appointment": {
        const result = await createAppointment(ctx, action.input, options);
        if (!result.ok) return { ok: false, message: result.message };
        return {
          ok: true,
          message: `Appointment booked: ${result.roomLabel ?? action.label} on ${formatLocalDateTime(result.startsAt ?? action.input.startsAtIso, ctx.timezone)}.`,
          data: { appointmentId: result.appointmentId ?? null },
        };
      }

      case "cancel_appointment": {
        const result = await cancelAppointment(ctx, action.appointmentId, options);
        if (!result.ok) return { ok: false, message: result.message };
        return {
          ok: true,
          message: `Cancelled "${result.roomLabel ?? action.label}" on ${action.startsAtLabel}.`,
        };
      }

      case "confirm_prescription": {
        const result = await confirmPrescriptionDraft(
          ctx.userId,
          action.prescriptionId,
          { channel: "whatsapp" },
        );
        if (!result.ok) {
          return { ok: false, message: result.error ?? "Could not confirm prescription." };
        }
        const times =
          result.reminderLocalTimes.length > 0
            ? ` (${result.reminderLocalTimes.join(", ")} ${ctx.timezone})`
            : "";
        return {
          ok: true,
          message:
            `Added ${result.verifiedMedicineNames.length} medicine(s) and created ${result.remindersActivated} reminder schedule(s)${times}.\n` +
            `View them: ${getAppBaseUrl()}/patient`,
          data: {
            remindersActivated: result.remindersActivated,
            scheduledInstances: result.scheduledInstances,
          },
        };
      }
      default:
        return { ok: false, message: "Unsupported confirmation action." };
    }
  } catch (err) {
    console.error("[whatsapp] confirmed action failed", {
      action: action.type,
      error: errorMessage(err),
    });
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

export function formatDoseLine(dose: TodayDose): string {
  const status = dose.takenAt ? "Taken" : dose.skippedAt ? "Skipped" : "Pending";
  const name = dose.strength
    ? `${dose.medicationName} ${dose.strength}`
    : dose.medicationName;
  return `${dose.localTime} ${name} - ${status}`;
}
