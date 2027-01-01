import "server-only";

import { getAppBaseUrl } from "@/lib/app-url";
import {
  getHealthMetricsSummary,
  getMedicationList,
  getReminderSchedule,
  getTimelineSummary,
  getTodayDoses,
  getUpcomingAppointments,
  listLabReports,
  listPassportShares,
  loadPatientContext,
  markDoseTaken,
  skipDose,
  snoozeDose,
  type PatientToolContext,
  type TodayDose,
} from "@/lib/patient/assistant-tools";
import {
  evaluatePatientInteractions,
  formatInteractionSummary,
} from "@/lib/patient/interactions";
import {
  editDraftMedication,
  getDraftPrescriptionForUser,
} from "@/lib/patient/prescription-draft-service";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { parseDeterministicCommand } from "./commands";
import {
  WHATSAPP_HELP_TEXT,
  WHATSAPP_NOT_LINKED_TEXT,
  buildPrescriptionDraftMessage,
  formatLocalDateLabel,
  formatLocalDateTime,
  optedInMessage,
  optedOutMessage,
  shortHelpMenu,
  welcomeMessage,
} from "./copy";
import {
  consumeLinkCode,
  ensureConversation,
  setOptIn,
  setOptOut,
  updateConversation,
  type WhatsAppConversation,
  type WhatsAppIdentity,
} from "./identity";
import {
  executeConfirmedAction,
  executeWhatsAppTool,
  type PendingAction,
  type WhatsAppToolContext,
} from "./tools";
import { getLocalDateKey } from "./time";

export interface InboundRouterInput {
  waId: string;
  text: string;
  messageType: string;
  waMessageId: string;
  identity: WhatsAppIdentity | null;
  now?: Date;
}

export interface InboundRouterResult {
  replies: string[];
  identityId: string | null;
}

const STOP_KEYWORDS = new Set(["STOP", "UNSUBSCRIBE", "STOP ALL"]);
const CONFIRM_KEYWORDS = new Set(["YES", "Y", "OK", "OKAY", "CONFIRM"]);
const CANCEL_KEYWORDS = new Set(["CANCEL", "NO", "N", "ABORT"]);

function doseStatus(dose: TodayDose): string {
  if (dose.takenAt) return "Taken";
  if (dose.skippedAt) return "Skipped";
  return "Pending";
}

function formatDoseBullet(dose: TodayDose): string {
  const strength = dose.strength ? ` ${dose.strength}` : "";
  const dosePart = dose.dose ? ` (${dose.dose})` : "";
  return `• ${dose.localTime} ${dose.medicationName}${strength}${dosePart} — ${doseStatus(dose)}`;
}

function badgeLabel(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

async function saveConversation(
  identityId: string,
  state: string,
  context: Record<string, unknown>,
  nowIso: string,
): Promise<void> {
  await updateConversation(identityId, {
    state,
    context,
    lastInboundAt: nowIso,
  });
}

async function formatDraftSummaryForUser(
  ctx: PatientToolContext,
  prescriptionId: string,
): Promise<string | null> {
  const draft = await getDraftPrescriptionForUser(ctx.userId, prescriptionId);
  if (!draft.prescription) return null;
  let interactionNote: string | null = null;
  try {
    const interaction = await evaluatePatientInteractions({
      id: ctx.patientId,
      home_org_id: ctx.homeOrgId,
    });
    interactionNote = formatInteractionSummary(interaction) || null;
  } catch {
    interactionNote = null;
  }
  return buildPrescriptionDraftMessage({
    patientName: draft.prescription.patient_name_on_rx || ctx.patientName,
    hospitalName: draft.prescription.hospital_name,
    doctorName: draft.prescription.doctor_name,
    medications: draft.medications.map((m) => ({
      medication_name: m.medication_name,
      strength_value: m.strength_value,
      strength_unit: m.strength_unit,
      dose_value: m.dose_value,
      dose_unit: m.dose_unit,
      frequency: m.frequency,
      duration_text: m.duration_text,
      is_prn: Boolean(m.is_prn),
      flagged_fields: m.flagged_fields ?? [],
      confidence_tier: m.confidence_tier,
      ocr_confidence: m.ocr_confidence,
    })),
    interactionNote,
    baseUrl: getAppBaseUrl(),
  });
}

async function buildScheduleReply(ctx: PatientToolContext): Promise<string> {
  const schedule = await getReminderSchedule(ctx);
  const prefs = schedule.reminderPreferences;
  const lines = [
    `Reminder times (${schedule.timezone}):`,
    `• Morning ${prefs.morning}`,
    `• Afternoon ${prefs.afternoon}`,
    `• Evening ${prefs.evening}`,
    `• Bedtime ${prefs.bedtime}`,
  ];
  if (schedule.schedules.length === 0) {
    lines.push("", "No active medication schedules.");
  } else {
    lines.push("", "Active schedules:");
    for (const s of schedule.schedules) {
      lines.push(`• ${s.medicationName}: ${s.localTimes.join(", ") || "—"}`);
    }
  }
  lines.push(`Manage on web: ${getAppBaseUrl()}/patient/settings`);
  return lines.join("\n");
}

async function buildTodayReply(ctx: PatientToolContext): Promise<string> {
  const doses = await getTodayDoses(ctx);
  const label = formatLocalDateLabel(new Date(), ctx.timezone);
  if (doses.length === 0) {
    return `No scheduled medicines for today (${label}, ${ctx.timezone}).\nView reminders: ${getAppBaseUrl()}/patient/reminders`;
  }
  return [
    `Today's medicines (${label}, ${ctx.timezone}):`,
    ...doses.map(formatDoseBullet),
    "",
    "Reply TAKEN, SNOOZE 10, or SKIP for the next pending dose.",
  ].join("\n");
}

async function buildMedsReply(ctx: PatientToolContext): Promise<string> {
  const meds = await getMedicationList(ctx);
  if (meds.length === 0) {
    return `No active medicines recorded.\nSend a prescription photo or view ${getAppBaseUrl()}/patient/prescriptions`;
  }
  const lines = meds.map((m, i) => {
    const strength = m.strength ? ` ${m.strength}` : "";
    const details = [
      m.dose ? `take ${m.dose}` : null,
      m.frequency,
      m.durationText,
      m.isPrn ? "as needed (PRN)" : null,
    ].filter(Boolean);
    return `${i + 1}. ${m.medicationName}${strength}${details.length ? ` — ${details.join(" · ")}` : ""}`;
  });
  return [
    `Active medicines (${meds.length}):`,
    ...lines,
    `View on web: ${getAppBaseUrl()}/patient`,
  ].join("\n");
}

async function buildAppointmentsReply(ctx: PatientToolContext): Promise<string> {
  const appts = await getUpcomingAppointments(ctx);
  if (appts.length === 0) {
    return `No upcoming appointments.\nBook on web: ${getAppBaseUrl()}/patient/appointments`;
  }
  const lines = appts.map((a, i) => {
    const start = formatLocalDateTime(a.startsAt, ctx.timezone);
    return `${i + 1}. ${a.roomLabel || "Clinic appointment"} — ${start} (${badgeLabel(a.status)})`;
  });
  return [
    "Upcoming appointments:",
    ...lines,
    `Manage on web: ${getAppBaseUrl()}/patient/appointments`,
  ].join("\n");
}

async function buildSharesReply(ctx: PatientToolContext): Promise<string> {
  const shares = await listPassportShares(ctx);
  const active = shares.filter((s) => s.status === "active");
  if (active.length === 0) {
    return `No active Health Passport share links.\nCreate one on web: ${getAppBaseUrl()}/patient/passport`;
  }
  const lines = active.map(
    (s) =>
      `• ${s.recipientLabel} — expires ${formatLocalDateTime(s.expiresAt, ctx.timezone)}\n  id: ${s.id.slice(0, 8)} — ${s.shareUrl}`,
  );
  return [
    "Active Health Passport shares:",
    ...lines,
    "",
    "Reply REVOKE <id or recipient> to revoke one.",
  ].join("\n");
}

async function buildTimelineReply(ctx: PatientToolContext): Promise<string> {
  const events = await getTimelineSummary(ctx);
  if (events.length === 0) {
    return `No recent health record events.\nView timeline: ${getAppBaseUrl()}/patient/timeline`;
  }
  const lines = events.map((e) => `• ${e.dateLabel} — ${e.title}${e.summary ? `: ${e.summary}` : ""}`);
  return [
    "Recent health timeline:",
    ...lines,
    `Full timeline: ${getAppBaseUrl()}/patient/timeline`,
  ].join("\n");
}

async function buildMetricsReply(ctx: PatientToolContext): Promise<string> {
  const metrics = await getHealthMetricsSummary(ctx);
  const row = metrics.today ?? metrics.latest;
  const label = metrics.today
    ? "Today"
    : row
      ? `Latest (${row.metricDate})`
      : null;
  if (!row || !label) {
    return `No synced health metrics yet.\nAdd or sync on web: ${getAppBaseUrl()}/patient`;
  }
  const parts: string[] = [];
  if (row.steps !== null) parts.push(`steps ${row.steps}`);
  if (row.heartRateBpm !== null) parts.push(`heart rate ${row.heartRateBpm} bpm`);
  if (row.caloriesKcal !== null) parts.push(`calories ${row.caloriesKcal} kcal`);
  if (row.activeMinutes !== null) parts.push(`active ${row.activeMinutes} min`);
  if (row.distanceKm !== null) parts.push(`distance ${row.distanceKm} km`);
  if (row.sleepHours !== null) parts.push(`sleep ${row.sleepHours} h`);
  if (parts.length === 0) parts.push("no measurements recorded");
  return [
    `${label} health metrics (${metrics.timezone}):`,
    parts.join(" · "),
    `Details: ${getAppBaseUrl()}/patient`,
  ].join("\n");
}

async function buildLabReportsReply(ctx: PatientToolContext): Promise<string> {
  const reports = await listLabReports(ctx);
  if (reports.length === 0) {
    return `No lab reports recorded.\nView records: ${getAppBaseUrl()}/patient/passport`;
  }
  const lines = reports.map((r, i) => {
    const meta = [r.labName, r.reportDate].filter(Boolean).join(" · ");
    return `${i + 1}. ${r.title}${meta ? ` — ${meta}` : ""} (${r.status})`;
  });
  return [
    "Lab reports:",
    ...lines,
    `View on web (sign-in required): ${getAppBaseUrl()}/patient/passport`,
  ].join("\n");
}

export async function routeInboundMessage(
  input: InboundRouterInput,
): Promise<InboundRouterResult> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const text = input.text.trim();
  const upper = text.toUpperCase();
  let identity = input.identity;

  // 1. Opt-out keywords
  if (STOP_KEYWORDS.has(upper)) {
    if (identity) {
      await setOptOut(identity);
      const conv = await ensureConversation(identity.id);
      if (conv) {
        await saveConversation(identity.id, "idle", {}, nowIso);
      }
      return { replies: [optedOutMessage()], identityId: identity.id };
    }
    return { replies: [WHATSAPP_NOT_LINKED_TEXT], identityId: null };
  }

  // 2. Link code / START
  const startMatch = text.match(/^START(?:\s+(\d{6}))?$/i);
  if (startMatch) {
    const code = startMatch[1];
    if (code) {
      const limit = checkRateLimit(`wa:link:${input.waId}`, {
        limit: 5,
        windowMs: 10 * 60_000,
      });
      if (!limit.allowed) {
        return {
          replies: [
            `Too many linking attempts. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).`,
          ],
          identityId: identity?.id ?? null,
        };
      }
      const linked = await consumeLinkCode({ code, waId: input.waId, now });
      if (linked.ok) {
        await ensureConversation(linked.identity.id);
        await saveConversation(linked.identity.id, "idle", {}, nowIso);
        return {
          replies: [welcomeMessage(linked.fullName.split(/\s+/)[0] || "")],
          identityId: linked.identity.id,
        };
      }
      return {
        replies: [
          "That linking code is invalid or expired.\nOpen Carefolio → Settings → WhatsApp, generate a new 6-digit code, then send START <code> within 10 minutes.",
        ],
        identityId: identity?.id ?? null,
      };
    }
    if (identity) {
      if (identity.opted_out_at) {
        await setOptIn(identity);
        identity = { ...identity, opted_out_at: null, opted_in_at: nowIso };
        return { replies: [optedInMessage()], identityId: identity.id };
      }
      return {
        replies: [
          "WhatsApp is already connected to your Carefolio account. Send HELP to see what I can do, or send a prescription photo.",
        ],
        identityId: identity.id,
      };
    }
    return { replies: [WHATSAPP_NOT_LINKED_TEXT], identityId: null };
  }

  // 3. Unlinked numbers get linking instructions only.
  if (!identity) {
    if (input.messageType === "document") {
      return {
        replies: [
          "Please send a prescription as a JPEG or PNG photo, not a document.\n\n" +
            WHATSAPP_NOT_LINKED_TEXT,
        ],
        identityId: null,
      };
    }
    return { replies: [WHATSAPP_NOT_LINKED_TEXT], identityId: null };
  }

  // Opted-out identities only re-enable with START.
  if (identity.opted_out_at) {
    return {
      replies: [
        "You have unsubscribed from Carefolio WhatsApp messages. Send START to re-enable them.",
      ],
      identityId: identity.id,
    };
  }

  await updateConversation(identity.id, { lastInboundAt: nowIso });
  const conversation: WhatsAppConversation | null =
    await ensureConversation(identity.id);
  const state = conversation?.state ?? "idle";
  const context = conversation?.context ?? {};

  if (input.messageType === "document") {
    return {
      replies: [
        "Please send the prescription as a JPEG or PNG photo, not a document. You can also type medicine details manually.",
      ],
      identityId: identity.id,
    };
  }

  if (!text && input.messageType !== "image") {
    return {
      replies: [
        "I can read text messages and prescription photos (JPEG/PNG). Type HELP to see commands.",
      ],
      identityId: identity.id,
    };
  }

  // 4. Active conversation state
  if (state === "confirming_action") {
    const pendingRaw = context.pendingAction as PendingAction | undefined;
    if (CONFIRM_KEYWORDS.has(upper)) {
      const patientCtx = await loadPatientContext(identity.user_id);
      if (!pendingRaw || !patientCtx) {
        await saveConversation(identity.id, "idle", {}, nowIso);
        return {
          replies: ["There is nothing pending to confirm."],
          identityId: identity.id,
        };
      }
      const toolCtx: WhatsAppToolContext = {
        ...patientCtx,
        identityId: identity.id,
      };
      const result = await executeConfirmedAction(toolCtx, pendingRaw);
      await saveConversation(identity.id, "idle", {}, nowIso);
      return { replies: [result.message], identityId: identity.id };
    }
    if (CANCEL_KEYWORDS.has(upper)) {
      await saveConversation(identity.id, "idle", {}, nowIso);
      return { replies: ["Cancelled."], identityId: identity.id };
    }
    // Unrelated message: drop the pending confirmation and process normally.
    await saveConversation(identity.id, "idle", {}, nowIso);
  } else if (state === "prescription_draft") {
    const prescriptionId =
      typeof context.prescriptionId === "string"
        ? context.prescriptionId
        : null;
    if (!prescriptionId) {
      await saveConversation(identity.id, "idle", {}, nowIso);
    } else if (upper === "CONFIRM") {
      const patientCtx = await loadPatientContext(identity.user_id);
      if (!patientCtx) {
        await saveConversation(identity.id, "idle", {}, nowIso);
        return {
          replies: ["I couldn't load your patient profile. Please check your account on the website."],
          identityId: identity.id,
        };
      }
      const toolCtx: WhatsAppToolContext = {
        ...patientCtx,
        identityId: identity.id,
      };
      const result = await executeConfirmedAction(toolCtx, {
        type: "confirm_prescription",
        prescriptionId,
      });
      if (result.ok) {
        await saveConversation(identity.id, "idle", {}, nowIso);
        // Keep a short state transition note in context-free idle state.
        return { replies: [result.message], identityId: identity.id };
      }
      return {
        replies: [
          `${result.message}\nReply EDIT <number> <field> <value>, or CANCEL.`,
        ],
        identityId: identity.id,
      };
    } else if (CANCEL_KEYWORDS.has(upper)) {
      await saveConversation(identity.id, "idle", {}, nowIso);
      return {
        replies: [
          "Cancelled the prescription review. The scan remains in your records as a draft on the website.",
        ],
        identityId: identity.id,
      };
    } else {
      const editMatch = text.match(/^EDIT\s+(\d+)\s+([a-zA-Z_-]+)\s+(.+)$/i);
      if (editMatch) {
        const patientCtx = await loadPatientContext(identity.user_id);
        if (!patientCtx) {
          return {
            replies: ["I couldn't load your patient profile."],
            identityId: identity.id,
          };
        }
        const result = await editDraftMedication({
          userId: patientCtx.userId,
          prescriptionId,
          index: Number(editMatch[1]),
          field: editMatch[2]!,
          value: editMatch[3]!,
        });
        if (!result.ok) {
          return {
            replies: [
              `${result.error ?? "Could not apply that edit."}\nReply EDIT <number> <field> <value>, or CANCEL.`,
            ],
            identityId: identity.id,
          };
        }
        const summary = await formatDraftSummaryForUser(patientCtx, prescriptionId);
        return {
          replies: [
            summary
              ? `Updated.\n\n${summary}`
              : "Updated the medicine.",
          ],
          identityId: identity.id,
        };
      }
      return {
        replies: [
          "For this prescription draft, reply CONFIRM to add the medicines, EDIT <number> <field> <value> (e.g. EDIT 1 frequency twice daily), or CANCEL.",
        ],
        identityId: identity.id,
      };
    }
  } else if (state === "awaiting_prescription_ocr") {
    return {
      replies: [
        "I'm still reading your prescription photo. I'll message you as soon as it's ready.",
      ],
      identityId: identity.id,
    };
  }

  const patientCtx = await loadPatientContext(identity.user_id);
  if (!patientCtx) {
    await saveConversation(identity.id, "idle", {}, nowIso);
    return {
      replies: [
        "I couldn't find your Carefolio patient profile. Please make sure your account is fully set up on the website.",
      ],
      identityId: identity.id,
    };
  }
  const toolCtx: WhatsAppToolContext = {
    ...patientCtx,
    identityId: identity.id,
  };

  // Free-form health data fallback if no deterministic command matches.
  const cmd = parseDeterministicCommand(text);

  if (cmd) {
    switch (cmd.type) {
      case "help":
        return { replies: [WHATSAPP_HELP_TEXT], identityId: identity.id };

      case "today":
        return {
          replies: [await buildTodayReply(patientCtx)],
          identityId: identity.id,
        };

      case "taken": {
        const result = await markDoseTaken(
          patientCtx,
          { query: cmd.query ?? undefined },
          { channel: "whatsapp", identityId: identity.id },
        );
        if (result.ok) {
          return { replies: [`✅ ${result.message}`], identityId: identity.id };
        }
        if (result.reason === "ambiguous" && result.candidates?.length) {
          return {
            replies: [
              "More than one dose matches. Reply TAKEN <time or medicine>, for example `TAKEN 08:00`:\n" +
                result.candidates.map(formatDoseBullet).join("\n"),
            ],
            identityId: identity.id,
          };
        }
        return { replies: [result.message], identityId: identity.id };
      }

      case "snooze": {
        const result = await snoozeDose(
          patientCtx,
          { minutes: cmd.minutes },
          { channel: "whatsapp", identityId: identity.id },
        );
        if (result.ok && result.dose) {
          return {
            replies: [
              `Snoozed ${result.dose.medicationName}${result.dose.strength ? ` ${result.dose.strength}` : ""} for ${result.minutes} minutes. I'll remind you again at ${result.untilLocalTime}.`,
            ],
            identityId: identity.id,
          };
        }
        if (result.reason === "ambiguous" && result.candidates?.length) {
          return {
            replies: [
              "More than one dose matches. Reply TAKEN/SNOOZE using a time or medicine name:\n" +
                result.candidates.map(formatDoseBullet).join("\n"),
            ],
            identityId: identity.id,
          };
        }
        return { replies: [result.message], identityId: identity.id };
      }

      case "skip": {
        const result = await skipDose(
          patientCtx,
          { query: cmd.query ?? undefined },
          { channel: "whatsapp", identityId: identity.id },
        );
        if (result.ok) {
          return {
            replies: [`Skipped: ${result.message}`],
            identityId: identity.id,
          };
        }
        if (result.reason === "ambiguous" && result.candidates?.length) {
          return {
            replies: [
              "More than one dose matches. Reply SKIP <time or medicine>, for example `SKIP 08:00`:\n" +
                result.candidates.map(formatDoseBullet).join("\n"),
            ],
            identityId: identity.id,
          };
        }
        return { replies: [result.message], identityId: identity.id };
      }

      case "schedule":
        return {
          replies: [await buildScheduleReply(patientCtx)],
          identityId: identity.id,
        };

      case "meds":
        return {
          replies: [await buildMedsReply(patientCtx)],
          identityId: identity.id,
        };

      case "appointments":
        return {
          replies: [await buildAppointmentsReply(patientCtx)],
          identityId: identity.id,
        };

      case "shares":
        return {
          replies: [await buildSharesReply(patientCtx)],
          identityId: identity.id,
        };

      case "labs":
        return {
          replies: [await buildLabReportsReply(patientCtx)],
          identityId: identity.id,
        };

      case "timeline":
        return {
          replies: [await buildTimelineReply(patientCtx)],
          identityId: identity.id,
        };

      case "metrics":
        return {
          replies: [await buildMetricsReply(patientCtx)],
          identityId: identity.id,
        };

      case "set_time": {
        const current = patientCtx.reminderPreferences[cmd.slot];
        if (current === cmd.time) {
          return {
            replies: [
              `Your ${cmd.slot} reminder time is already ${cmd.time}.`,
            ],
            identityId: identity.id,
          };
        }
        const pending: PendingAction = {
          type: "update_reminder_times",
          patch: { [cmd.slot]: cmd.time },
        };
        const prompt = `Update ${cmd.slot} reminder time from ${current} to ${cmd.time} and rebuild active schedules?\nReply YES to confirm or CANCEL.`;
        await saveConversation(
          identity.id,
          "confirming_action",
          { pendingAction: pending, prompt },
          nowIso,
        );
        return { replies: [prompt], identityId: identity.id };
      }

      case "set_timezone": {
        if (
          cmd.timezone.toLowerCase() === patientCtx.timezone.toLowerCase()
        ) {
          return {
            replies: [`Your time zone is already ${patientCtx.timezone}.`],
            identityId: identity.id,
          };
        }
        const pending: PendingAction = {
          type: "set_timezone",
          timezone: cmd.timezone,
        };
        const prompt = `Change your time zone from ${patientCtx.timezone} to ${cmd.timezone} and rebuild active schedules?\nReply YES to confirm or CANCEL.`;
        await saveConversation(
          identity.id,
          "confirming_action",
          { pendingAction: pending, prompt },
          nowIso,
        );
        return { replies: [prompt], identityId: identity.id };
      }

      case "delete_medication": {
        if (!cmd.query) {
          return {
            replies: [
              "Which medicine should I remove? Reply `DELETE <medicine name>` (for example `DELETE Metformin`).",
            ],
            identityId: identity.id,
          };
        }
        const meds = await getMedicationList(patientCtx);
        const q = cmd.query.toLowerCase();
        const exact = meds.filter(
          (m) => m.medicationName.toLowerCase() === q,
        );
        const matches =
          exact.length > 0
            ? exact
            : meds.filter((m) => m.medicationName.toLowerCase().includes(q));
        if (matches.length === 0) {
          return {
            replies: [`No active medicine matches "${cmd.query}".`],
            identityId: identity.id,
          };
        }
        if (matches.length > 1) {
          return {
            replies: [
              `More than one medicine matches "${cmd.query}": ${matches
                .map((m) => m.medicationName)
                .join(", ")}. Please be more specific.`,
            ],
            identityId: identity.id,
          };
        }
        const med = matches[0]!;
        const pending: PendingAction = {
          type: "delete_medication",
          medicationId: med.id,
          name: med.medicationName,
        };
        const prompt = `Remove ${med.medicationName} from your active medicines and stop its reminders?\nReply YES to confirm or CANCEL.`;
        await saveConversation(
          identity.id,
          "confirming_action",
          { pendingAction: pending, prompt },
          nowIso,
        );
        return { replies: [prompt], identityId: identity.id };
      }
    }
  }

  // 5b. Additional deterministic share / revoke commands
  const shareMatch = text.match(
    /^share\s+(?:my\s+)?(?:health\s+)?passport(?:\s+with\s+(.+?))?(?:\s+for\s+(\d+)\s*(hours?|hrs?|h|days?|d))?\s*\??$/i,
  );
  if (shareMatch) {
    const label = shareMatch[1]?.trim() || "Visiting clinician";
    const amount = shareMatch[2] ? Number(shareMatch[2]) : 24;
    const unit = (shareMatch[3] ?? "hours").toLowerCase();
    const hours = Math.min(
      Math.max(unit.startsWith("d") ? amount * 24 : amount, 1),
      720,
    );
    const pending: PendingAction = {
      type: "create_share",
      input: { recipientLabel: label, expiresInHours: hours },
      label,
      hours,
    };
    const prompt = `Create a Health Passport link for "${label}", valid ${hours} hours, including prescriptions, lab reports, and medications? Reply YES or CANCEL.`;
    await saveConversation(
      identity.id,
      "confirming_action",
      { pendingAction: pending, prompt },
      nowIso,
    );
    return { replies: [prompt], identityId: identity.id };
  }

  const revokeMatch = text.match(/^REVOKE(?:\s+(.+))?$/i);
  if (revokeMatch) {
    const query = revokeMatch[1]?.trim();
    const shares = await listPassportShares(patientCtx);
    const active = shares.filter((s) => s.status === "active");
    if (active.length === 0) {
      return {
        replies: ["You have no active share links to revoke."],
        identityId: identity.id,
      };
    }
    if (!query) {
      return {
        replies: [
          "Which share should I revoke? Reply `REVOKE <id or recipient>`:\n" +
            active
              .map(
                (s) =>
                  `• ${s.id.slice(0, 8)} — ${s.recipientLabel} (expires ${formatLocalDateTime(s.expiresAt, patientCtx.timezone)})`,
              )
              .join("\n"),
        ],
        identityId: identity.id,
      };
    }
    const q = query.toLowerCase();
    const matches = active.filter(
      (s) =>
        s.id.toLowerCase().startsWith(q) ||
        s.recipientLabel.toLowerCase().includes(q),
    );
    if (matches.length === 0) {
      return {
        replies: [`No active share link matches "${query}".`],
        identityId: identity.id,
      };
    }
    if (matches.length > 1) {
      return {
        replies: [
          `More than one active share matches "${query}". Use a share id:\n` +
            matches.map((s) => `• ${s.id.slice(0, 8)} — ${s.recipientLabel}`).join("\n"),
        ],
        identityId: identity.id,
      };
    }
    const share = matches[0]!;
    const pending: PendingAction = {
      type: "revoke_share",
      shareId: share.id,
      label: share.recipientLabel,
    };
    const prompt = `Revoke the Health Passport link shared with "${share.recipientLabel}"? Reply YES or CANCEL.`;
    await saveConversation(
      identity.id,
      "confirming_action",
      { pendingAction: pending, prompt },
      nowIso,
    );
    return { replies: [prompt], identityId: identity.id };
  }

  // 6. Free-form text -> Gemini function-calling agent
  if (input.messageType === "image" && !text) {
    return {
      replies: [
        "Please send the prescription as a photo attachment, or type HELP to see commands.",
      ],
      identityId: identity.id,
    };
  }

  const { runWhatsAppAgent, loadWhatsAppHistory } = await import("./agent");
  const history = await loadWhatsAppHistory(identity.id, input.waMessageId);
  const agentResult = await runWhatsAppAgent({
    ctx: toolCtx,
    text,
    history,
  });

  if (agentResult.pendingAction && agentResult.confirmationPrompt) {
    await saveConversation(
      identity.id,
      "confirming_action",
      {
        pendingAction: agentResult.pendingAction,
        prompt: agentResult.confirmationPrompt,
      },
      nowIso,
    );
    return {
      replies: [agentResult.reply],
      identityId: identity.id,
    };
  }

  return {
    replies: [agentResult.reply || shortHelpMenu()],
    identityId: identity.id,
  };
}

/** Helper for testability / diagnostics: local date in patient timezone. */
export function patientTodayKey(timezone: string, now = new Date()): string {
  return getLocalDateKey(now, timezone);
}

// Re-export helpers used by router tests and webhook.
export { executeWhatsAppTool };
export type { PendingAction };
