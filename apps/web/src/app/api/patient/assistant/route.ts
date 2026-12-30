import { randomBytes } from "node:crypto";
import { Type, type FunctionDeclaration } from "@google/genai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeminiClient, isGeminiConfigured } from "@/lib/ai/gemini-client";
import { GEMINI_OCR_MODEL } from "@/lib/ocr/gemini";
import { expandReminderSchedule } from "@/lib/reminders/dispatcher";
import {
  normalizeReminderPreferences,
  resolveTimesFromFrequency,
} from "@/lib/reminders/frequency";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().trim().min(1).max(2000),
});

const requestSchema = z.object({
  message: z.string().trim().min(1, "Message is required.").max(2000),
  history: z.array(messageSchema).max(12).default([]),
});

const ASSISTANT_TOOLS: FunctionDeclaration[] = [
  {
    name: "mark_dose_taken",
    description:
      "Marks a scheduled medication reminder instance as taken for the patient today.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        medicationName: {
          type: Type.STRING,
          description:
            "Optional medication name to match (e.g. 'Metformin'). If omitted, marks the earliest due/upcoming dose today.",
        },
      },
    },
  },
  {
    name: "update_reminder_times",
    description:
      "Updates the patient's daily reminder slot times (24-hour HH:MM) in Settings and refreshes active medication schedules.",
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
    name: "create_passport_share_link",
    description:
      "Creates a time-limited Health Passport sharing link for the patient's prescriptions, lab reports, and/or medications.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientLabel: {
          type: Type.STRING,
          description: "Doctor or clinic name, e.g. 'Dr. Mehta'",
        },
        expiresInHours: {
          type: Type.NUMBER,
          description: "Hours until link expires (1 to 720, default 24)",
        },
        includePrescriptions: { type: Type.BOOLEAN },
        includeLabReports: { type: Type.BOOLEAN },
        includeMedications: { type: Type.BOOLEAN },
      },
    },
  },
];

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "Gemini is not configured on the server." },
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

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid chat request." },
      { status: 400 },
    );
  }

  const [{ data: profile }, { data: patient }] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, timezone, reminder_preferences")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("patient_profiles")
      .select("id, display_name, home_org_id")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (!patient) {
    return NextResponse.json(
      { error: "Patient profile not found." },
      { status: 404 },
    );
  }

  const tz = profile?.timezone || "UTC";
  const prefs = normalizeReminderPreferences(profile?.reminder_preferences);
  const todayDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  // Load complete patient context in parallel
  const [
    { data: prescriptions },
    { data: medications },
    { data: labReports },
    { data: reminders },
    { data: appointments },
    { data: healthMetrics },
  ] = await Promise.all([
    supabase
      .from("prescriptions")
      .select(
        "id, reference_code, status, hospital_name, doctor_name, prescription_date, prerequisites, verified_medicine_names, created_at",
      )
      .eq("patient_id", patient.id)
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("medications")
      .select(
        "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, route, frequency, duration_text, original_directions, is_prn, active_for_reminders",
      )
      .eq("patient_id", patient.id)
      .eq("is_active", true)
      .not("prescription_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(25),
    supabase
      .from("lab_reports")
      .select(
        "id, report_title, lab_name, doctor_name, report_date, summary, results, status",
      )
      .eq("patient_id", patient.id)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("reminder_instances")
      .select(
        "id, due_at, status, reminder_schedules(medications(medication_name, dose_value, dose_unit))",
      )
      .eq("patient_id", patient.id)
      .in("status", ["pending", "claimed", "sent"])
      .order("due_at", { ascending: true })
      .limit(15),
    supabase
      .from("appointments")
      .select("id, room_label, status, created_at")
      .eq("patient_id", patient.id)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("health_daily_metrics")
      .select("steps, heart_rate_bpm, calories_kcal, active_minutes, distance_meters, sleep_minutes, metric_date")
      .eq("user_id", user.id)
      .eq("metric_date", todayDate)
      .maybeSingle(),
  ]);

  const patientContext = {
    patientName: profile?.full_name || patient.display_name,
    timezone: tz,
    todayDate,
    reminderSlotTimes: prefs,
    prescriptions: prescriptions ?? [],
    medications: medications ?? [],
    labReports: labReports ?? [],
    upcomingReminders: (reminders ?? []).map((r) => {
      const sched = Array.isArray(r.reminder_schedules)
        ? r.reminder_schedules[0]
        : r.reminder_schedules;
      const medRaw = sched && "medications" in sched ? sched.medications : null;
      const med = (Array.isArray(medRaw) ? medRaw[0] : medRaw) as {
        medication_name?: string;
        dose_value?: string | null;
        dose_unit?: string | null;
      } | null;
      return {
        id: r.id,
        dueAt: r.due_at,
        localTime: new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }).format(new Date(r.due_at)),
        status: r.status,
        medicationName: med?.medication_name ?? "Medication",
        dose: [med?.dose_value, med?.dose_unit].filter(Boolean).join(" "),
      };
    }),
    appointments: appointments ?? [],
    todayHealthMetrics: healthMetrics ?? null,
  };

  const systemInstruction = `You are Carefolio Assistant, a helpful, concise personal health-record assistant for ${patientContext.patientName}.
You have the patient's live records below (JSON). Answer questions strictly using these records—never invent medications, lab values, or diagnoses. If something is missing, say so clearly. Keep answers concise and actionable, and include a brief note that you do not provide medical diagnoses when clinical advice is requested.
When the patient asks you to perform an action (mark a dose taken, change reminder times, or generate a Health Passport sharing link), call the appropriate tool immediately.

PATIENT CONTEXT:
${JSON.stringify(patientContext)}`;

  const ai = createGeminiClient();
  const contents = [
    ...parsed.data.history.map((h) => ({
      role: h.role === "assistant" ? ("model" as const) : ("user" as const),
      parts: [{ text: h.text }],
    })),
    { role: "user" as const, parts: [{ text: parsed.data.message }] },
  ];

  const firstResp = await ai.models.generateContent({
    model: GEMINI_OCR_MODEL,
    contents,
    config: {
      systemInstruction,
      tools: [{ functionDeclarations: ASSISTANT_TOOLS }],
      temperature: 0.2,
    },
  });

  const functionCalls = firstResp.functionCalls ?? [];
  if (functionCalls.length === 0) {
    return NextResponse.json({
      reply:
        firstResp.text ||
        "I checked your records, but could not generate a response.",
      actionsPerformed: [],
    });
  }

  // Execute requested tool calls safely on behalf of the signed-in patient
  const actionsPerformed: string[] = [];
  const functionResponses: Array<{
    name: string;
    response: Record<string, unknown>;
  }> = [];

  for (const call of functionCalls) {
    const args = (call.args ?? {}) as Record<string, unknown>;

    if (call.name === "mark_dose_taken") {
      const targetName =
        typeof args.medicationName === "string"
          ? args.medicationName.toLowerCase().trim()
          : "";
      const match =
        patientContext.upcomingReminders.find((r) =>
          targetName ? r.medicationName.toLowerCase().includes(targetName) : true,
        ) ?? patientContext.upcomingReminders[0];

      if (!match) {
        functionResponses.push({
          name: call.name,
          response: { ok: false, message: "No scheduled reminders found to mark." },
        });
      } else {
        const { error: intakeErr } = await supabase
          .from("reminder_intake_events")
          .insert({
            reminder_instance_id: match.id,
            patient_id: patient.id,
            org_id: patient.home_org_id,
          });
        if (intakeErr) {
          functionResponses.push({
            name: call.name,
            response: { ok: false, message: intakeErr.message },
          });
        } else {
          actionsPerformed.push(`Marked ${match.medicationName} as taken`);
          functionResponses.push({
            name: call.name,
            response: {
              ok: true,
              medication: match.medicationName,
              scheduledTime: match.localTime,
            },
          });
        }
      }
    } else if (call.name === "update_reminder_times") {
      const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
      const nextPrefs = {
        morning:
          typeof args.morning === "string" && hhmm.test(args.morning)
            ? args.morning
            : prefs.morning,
        afternoon:
          typeof args.afternoon === "string" && hhmm.test(args.afternoon)
            ? args.afternoon
            : prefs.afternoon,
        evening:
          typeof args.evening === "string" && hhmm.test(args.evening)
            ? args.evening
            : prefs.evening,
        bedtime:
          typeof args.bedtime === "string" && hhmm.test(args.bedtime)
            ? args.bedtime
            : prefs.bedtime,
      };

      await supabase
        .from("profiles")
        .update({ reminder_preferences: nextPrefs })
        .eq("id", user.id);

      const { data: schedules } = await admin
        .from("reminder_schedules")
        .select("id, medications(frequency, is_prn)")
        .eq("patient_id", patient.id)
        .eq("status", "active");

      let updatedCount = 0;
      await Promise.all(
        (schedules ?? []).map(async (sched) => {
          const medRel = Array.isArray(sched.medications)
            ? sched.medications[0]
            : sched.medications;
          const freq = (medRel as { frequency?: string | null } | null)?.frequency ?? null;
          const isPrn = Boolean((medRel as { is_prn?: boolean } | null)?.is_prn);
          const localTimes = resolveTimesFromFrequency(freq, isPrn, nextPrefs);
          if (localTimes.length === 0) return;

          await Promise.all([
            admin
              .from("reminder_schedules")
              .update({ local_times: localTimes.map((t) => `${t}:00`) })
              .eq("id", sched.id),
            admin.rpc("supersede_pending_reminders", { p_schedule_id: sched.id }),
          ]);
          await expandReminderSchedule(sched.id);
          updatedCount += 1;
        }),
      );

      actionsPerformed.push("Updated reminder times");
      functionResponses.push({
        name: call.name,
        response: { ok: true, reminderSlotTimes: nextPrefs, updatedSchedules: updatedCount },
      });
    } else if (call.name === "create_passport_share_link") {
      const includeRx = args.includePrescriptions !== false;
      const includeLabs = args.includeLabReports !== false;
      const includeMeds = args.includeMedications !== false;
      const hours =
        typeof args.expiresInHours === "number"
          ? Math.min(Math.max(args.expiresInHours, 1), 720)
          : 24;

      const selectedPrescriptions = includeRx
        ? (prescriptions ?? []).map((p) => p.id)
        : [];
      const selectedLabReports = includeLabs
        ? (labReports ?? []).map((l) => l.id)
        : [];
      const selectedMedications = includeMeds
        ? (medications ?? []).map((m) => m.id)
        : [];

      if (
        selectedPrescriptions.length +
          selectedLabReports.length +
          selectedMedications.length ===
        0
      ) {
        functionResponses.push({
          name: call.name,
          response: { ok: false, message: "No records available to share." },
        });
      } else {
        const shareToken = randomBytes(24).toString("hex");
        const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
        const { error: shareErr } = await supabase.from("passport_shares").insert({
          patient_id: patient.id,
          user_id: user.id,
          share_token: shareToken,
          recipient_label:
            typeof args.recipientLabel === "string" && args.recipientLabel.trim()
              ? args.recipientLabel.trim()
              : "Visiting clinician",
          selected_prescriptions: selectedPrescriptions,
          selected_lab_reports: selectedLabReports,
          selected_medications: selectedMedications,
          expires_at: expiresAt,
        });
        if (shareErr) {
          functionResponses.push({
            name: call.name,
            response: { ok: false, message: shareErr.message },
          });
        } else {
          const sharePath = `/passport/${shareToken}`;
          actionsPerformed.push(`Created Health Passport share link (${sharePath})`);
          functionResponses.push({
            name: call.name,
            response: { ok: true, sharePath, expiresAt },
          });
        }
      }
    }
  }

  const secondResp = await ai.models.generateContent({
    model: GEMINI_OCR_MODEL,
    contents: [
      ...contents,
      ...(firstResp.candidates?.[0]?.content
        ? [firstResp.candidates[0].content]
        : []),
      {
        role: "user",
        parts: functionResponses.map((fr) => ({
          functionResponse: {
            name: fr.name,
            response: fr.response,
          },
        })),
      },
    ],
    config: {
      systemInstruction,
      temperature: 0.2,
    },
  });

  return NextResponse.json({
    reply:
      secondResp.text ||
      actionsPerformed.join(". ") ||
      "Done.",
    actionsPerformed,
  });
}
