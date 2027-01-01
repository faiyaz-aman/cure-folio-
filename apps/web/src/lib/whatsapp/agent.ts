import "server-only";

import { Type, type FunctionDeclaration } from "@google/genai";
import { createGeminiClient, isGeminiConfigured } from "@/lib/ai/gemini-client";
import { GEMINI_OCR_MODEL } from "@/lib/ocr/gemini";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  executeWhatsAppTool,
  type PendingAction,
  type WhatsAppToolContext,
} from "./tools";

const MAX_TOOL_STEPS = 4;
const MAX_HISTORY_MESSAGES = 10;

export const WHATSAPP_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_today_medications",
    description:
      "Get today's scheduled medicine doses and whether each is pending, taken, or skipped.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_medication_list",
    description: "List the patient's active medicines with strength, dose, frequency, duration.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_reminder_schedule",
    description: "Get the patient's reminder slot times and active medication schedules.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_upcoming_appointments",
    description: "List upcoming clinic appointments with their ids and start times.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "list_share_links",
    description: "List Health Passport share links with their ids, recipient labels, status and expiry.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "check_medication_interactions",
    description:
      "Run the existing interaction check against the reviewed dataset for the patient's active medicines. Returns decision support only, never a diagnosis.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_timeline_summary",
    description: "Get a short summary of recent health record events.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "get_health_metrics_summary",
    description: "Get a read-only summary of recent health daily metrics.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "list_lab_reports",
    description: "List the patient's lab report records.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "mark_dose_taken",
    description:
      "Mark today's matching scheduled dose as taken. If multiple match, the tool asks which one.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicationName: {
          type: Type.STRING,
          description: "Optional medicine name or time keyword, e.g. 'Metformin' or 'morning'.",
        },
        instanceId: {
          type: Type.STRING,
          description: "Optional exact reminder instance id from get_today_medications.",
        },
      },
    },
  },
  {
    name: "snooze_reminder",
    description:
      "Snooze today's matching dose and schedule an in-app reminder again after N minutes (1-240, default 10).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        minutes: { type: Type.NUMBER, description: "Minutes to snooze (1-240, default 10)." },
        medicationName: { type: Type.STRING, description: "Optional medicine name or time keyword." },
        instanceId: { type: Type.STRING, description: "Optional exact reminder instance id." },
      },
    },
  },
  {
    name: "skip_dose",
    description: "Mark today's matching scheduled dose as skipped.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicationName: { type: Type.STRING, description: "Optional medicine name or time keyword." },
        instanceId: { type: Type.STRING, description: "Optional exact reminder instance id." },
      },
    },
  },
  {
    name: "update_reminder_times",
    description:
      "Request changing one or more daily reminder slot times (24-hour HH:MM). The tool returns a confirmation prompt; do not say it is done until the user confirms YES.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        morning: { type: Type.STRING, description: "HH:MM 24h time, e.g. 08:30" },
        afternoon: { type: Type.STRING, description: "HH:MM 24h time, e.g. 14:00" },
        evening: { type: Type.STRING, description: "HH:MM 24h time, e.g. 20:00" },
        bedtime: { type: Type.STRING, description: "HH:MM 24h time, e.g. 22:00" },
      },
    },
  },
  {
    name: "set_timezone",
    description:
      "Request changing the patient's IANA time zone (e.g. Asia/Kolkata). Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        timezone: { type: Type.STRING, description: "IANA time zone, e.g. Asia/Kolkata" },
      },
      required: ["timezone"],
    },
  },
  {
    name: "create_passport_share_link",
    description:
      "Request creating a time-limited Health Passport sharing link. Returns a confirmation prompt; do not claim it is created until the user confirms YES.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientLabel: { type: Type.STRING, description: "Doctor or clinic name, e.g. Dr Mehta" },
        expiresInHours: { type: Type.NUMBER, description: "Hours until expiry (1-720, default 24)" },
        includePrescriptions: { type: Type.BOOLEAN },
        includeLabReports: { type: Type.BOOLEAN },
        includeMedications: { type: Type.BOOLEAN },
      },
    },
  },
  {
    name: "revoke_share_link",
    description: "Request revoking an active Health Passport share link. Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        shareId: { type: Type.STRING, description: "Share id from list_share_links." },
        recipientLabel: { type: Type.STRING, description: "Recipient label to match." },
      },
    },
  },
  {
    name: "update_medication",
    description:
      "Request changing a medicine's details (name, strength, dose, frequency, duration, PRN). Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicationId: { type: Type.STRING },
        medicationName: { type: Type.STRING, description: "Current medicine name to match." },
        newMedicationName: { type: Type.STRING },
        strengthValue: { type: Type.STRING },
        strengthUnit: { type: Type.STRING },
        doseValue: { type: Type.STRING },
        doseUnit: { type: Type.STRING },
        frequency: { type: Type.STRING },
        durationText: { type: Type.STRING },
        isPrn: { type: Type.BOOLEAN },
      },
    },
  },
  {
    name: "delete_medication",
    description:
      "Request removing an active medicine (soft delete) and stopping its reminders. Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicationId: { type: Type.STRING },
        medicationName: { type: Type.STRING, description: "Medicine name to match." },
      },
    },
  },
  {
    name: "create_appointment",
    description:
      "Request booking a clinic appointment. Provide start and end as ISO datetime strings. Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        startsAtIso: { type: Type.STRING, description: "ISO start datetime" },
        endsAtIso: { type: Type.STRING, description: "ISO end datetime" },
        roomLabel: { type: Type.STRING, description: "Optional title/location" },
        clinicianUserId: { type: Type.STRING },
      },
      required: ["startsAtIso", "endsAtIso"],
    },
  },
  {
    name: "cancel_appointment",
    description: "Request cancelling an upcoming appointment. Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appointmentId: { type: Type.STRING, description: "Appointment id from get_upcoming_appointments." },
      },
      required: ["appointmentId"],
    },
  },
  {
    name: "confirm_prescription_draft",
    description:
      "Request confirming an OCR prescription draft and creating reminders. Returns a confirmation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        prescriptionId: { type: Type.STRING },
      },
    },
  },
  {
    name: "cancel_prescription_draft",
    description: "Cancel the pending prescription draft review without creating reminders.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "start_prescription_upload",
    description: "Tell the user how to send a prescription photo.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "add_manual_medication",
    description:
      "Record a medicine manually when the patient has no photo or OCR failed. Patient-reported; advise confirming with doctor/pharmacist.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicationName: { type: Type.STRING },
        strengthValue: { type: Type.STRING },
        strengthUnit: { type: Type.STRING },
        doseValue: { type: Type.STRING },
        doseUnit: { type: Type.STRING },
        frequency: { type: Type.STRING },
        durationText: { type: Type.STRING },
        isPrn: { type: Type.BOOLEAN },
      },
      required: ["medicationName"],
    },
  },
];

const ALLOWED_TOOLS = new Set(
  WHATSAPP_TOOL_DECLARATIONS.map((d) => d.name).filter((n): n is string => Boolean(n)),
);

export interface AgentHistoryMessage {
  role: "user" | "assistant";
  text: string;
  waMessageId?: string;
}

export interface WhatsAppAgentResult {
  reply: string;
  pendingAction?: PendingAction;
  confirmationPrompt?: string;
  actionsPerformed: string[];
}

const EMERGENCY_PATTERN =
  /\b(emergency|chest pain|can'?t breathe|severe bleeding|unconscious|suicide|overdose|stroke|heart attack)\b/i;

export function isEmergencyText(text: string): boolean {
  return EMERGENCY_PATTERN.test(text);
}

export const EMERGENCY_REPLY =
  "If this is a medical emergency, call your local emergency number or go to the nearest emergency department immediately. Carefolio cannot handle emergencies.";

/** Load trimmed recent WhatsApp history for an identity (excludes current message). */
export async function loadWhatsAppHistory(
  identityId: string,
  excludeWaMessageId?: string,
  limit = MAX_HISTORY_MESSAGES,
): Promise<AgentHistoryMessage[]> {
  const admin = createSupabaseAdminClient();
  if (!admin) return [];

  const { data } = await admin
    .from("whatsapp_messages")
    .select("wa_message_id, direction, body, message_type")
    .eq("identity_id", identityId)
    .in("message_type", ["text", "buttons", "image", "interactive"])
    .not("body", "is", null)
    .order("created_at", { ascending: false })
    .limit(limit + 1);

  const rows = (data ?? [])
    .filter((r) => r.wa_message_id !== excludeWaMessageId)
    .slice(0, limit)
    .reverse();

  return rows
    .filter((r) => typeof r.body === "string" && r.body.trim().length > 0)
    .map((r) => ({
      role: (r.direction === "inbound" ? "user" : "assistant") as
        | "user"
        | "assistant",
      text: String(r.body).slice(0, 1000),
    }));
}

function buildSystemInstruction(ctx: WhatsAppToolContext, todayLabel: string): string {
  return `You are the Carefolio WhatsApp assistant for ${ctx.patientName} (first name: ${ctx.firstName}).
Patient time zone: ${ctx.timezone}. Today in the patient's local time: ${todayLabel}.
You are chatting 1:1 on WhatsApp. Keep replies short, plain text, mobile-friendly (no markdown tables, no HTML). You may answer in English, Hindi, or Hinglish to match the patient.

Rules:
- Use the provided tools for ALL patient data and actions. Never invent medications, doses, appointments, share links, lab values, or diagnoses.
- Only discuss this patient's own linked account.
- If a tool returns requires_confirmation=true, relay the confirmation prompt and wait for YES/CANCEL. Never claim an action is done before it is executed.
- For medication changes or clinical questions, remind the patient to confirm with their doctor or pharmacist. Never diagnose.
- If the user mentions an emergency (chest pain, trouble breathing, severe bleeding, overdose, stroke, etc.), give emergency guidance immediately.
- Prefer tools over guessing. If a request is ambiguous, ask a short clarifying question.
- For anything better done visually, include the relevant Carefolio link: ${getBaseUrl()}/patient, /patient/reminders, /patient/settings.`;
}

function getBaseUrl(): string {
  const explicit =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "");
  return (explicit || "http://localhost:3000").replace(/\/+$/, "");
}

export async function runWhatsAppAgent(params: {
  ctx: WhatsAppToolContext;
  text: string;
  history: AgentHistoryMessage[];
}): Promise<WhatsAppAgentResult> {
  const { ctx, text, history } = params;

  if (isEmergencyText(text)) {
    return { reply: EMERGENCY_REPLY, actionsPerformed: [] };
  }

  if (!isGeminiConfigured()) {
    return {
      reply:
        "The Carefolio assistant is temporarily unavailable. Type HELP to see the commands that still work.",
      actionsPerformed: [],
    };
  }

  const todayLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: ctx.timezone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());

  const systemInstruction = buildSystemInstruction(ctx, todayLabel);
  const contents: Array<{
    role: "user" | "model";
    parts: Array<Record<string, unknown>>;
  }> = [
    ...history.slice(-MAX_HISTORY_MESSAGES).map((h) => ({
      role: h.role === "assistant" ? ("model" as const) : ("user" as const),
      parts: [{ text: h.text }] as Array<Record<string, unknown>>,
    })),
    { role: "user", parts: [{ text }] },
  ];

  const ai = createGeminiClient();
  const actionsPerformed: string[] = [];
  let pendingAction: PendingAction | undefined;
  let confirmationPrompt: string | undefined;
  let finalText = "";

  try {
    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      const response = await ai.models.generateContent({
        model: GEMINI_OCR_MODEL,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: WHATSAPP_TOOL_DECLARATIONS }],
          temperature: 0.2,
        },
      });

      const functionCalls = response.functionCalls ?? [];
      if (functionCalls.length === 0) {
        finalText = (response.text ?? "").trim();
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) contents.push(modelContent as never);

      const functionResponses: Array<{
        functionResponse: { name: string; response: Record<string, unknown> };
      }> = [];

      for (const call of functionCalls) {
        const name = call.name ?? "";
        const args = (call.args ?? {}) as Record<string, unknown>;
        if (!ALLOWED_TOOLS.has(name)) {
          functionResponses.push({
            functionResponse: {
              name: name || "unknown",
              response: { ok: false, message: "Tool is not allowed." },
            },
          });
          continue;
        }

        const result = await executeWhatsAppTool(ctx, name, args);
        actionsPerformed.push(
          result.ok ? `${name}: ok` : `${name}: failed`,
        );

        if (result.requiresConfirmation && result.pendingAction) {
          pendingAction = result.pendingAction;
          confirmationPrompt =
            result.confirmationPrompt ?? result.message;
          functionResponses.push({
            functionResponse: {
              name,
              response: {
                ok: true,
                requires_confirmation: true,
                prompt: confirmationPrompt,
                instruction:
                  "Relay this confirmation prompt to the user and wait for YES or CANCEL. Do not say the action is complete.",
              },
            },
          });
        } else {
          const responseData: Record<string, unknown> = {
            ok: result.ok,
            message: result.message,
          };
          if (result.data) responseData.data = result.data;
          functionResponses.push({
            functionResponse: { name, response: responseData },
          });
        }
      }

      contents.push({
        role: "user",
        parts: functionResponses as unknown as Array<Record<string, unknown>>,
      });

      if (step === MAX_TOOL_STEPS - 1) {
        finalText =
          "I've gathered the information. Reply HELP for supported commands or try rephrasing your request.";
      }
    }
  } catch (err) {
    console.error("[whatsapp] agent failed", {
      error: err instanceof Error ? err.message : "unknown",
    });
    return {
      reply:
        "I couldn't reach the assistant service just now. Please try again in a moment or type HELP.",
      actionsPerformed,
    };
  }

  if (pendingAction && confirmationPrompt) {
    return {
      reply: confirmationPrompt,
      pendingAction,
      confirmationPrompt,
      actionsPerformed,
    };
  }

  return {
    reply:
      finalText ||
      "I couldn't complete that request. Type HELP to see what I can do.",
    actionsPerformed,
  };
}
