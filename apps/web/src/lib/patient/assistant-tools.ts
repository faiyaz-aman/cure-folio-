import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { getAppBaseUrl } from "@/lib/app-url";
import { expandReminderSchedule } from "@/lib/reminders/dispatcher";
import {
  normalizeReminderPreferences,
  resolveTimesFromFrequency,
  type ReminderPreferences,
} from "@/lib/reminders/frequency";
import { ianaTimezoneSchema } from "@/lib/schemas/domain";
import {
  createSupabaseAdminClient,
  type SupabaseAdminClient,
} from "@/lib/supabase/admin";
import { STORAGE_BUCKET_SCANS } from "@/lib/supabase/env";
import { logWhatsAppAudit } from "@/lib/whatsapp/audit";
import { parseTimeExpression } from "@/lib/whatsapp/commands";
import { formatLocalTime, formatShareStatus } from "@/lib/whatsapp/copy";
import {
  getLocalDateKey,
  getLocalDayRangeIso,
  getLocalTimeHHMM,
  parseTstzRange,
} from "@/lib/whatsapp/time";
import {
  evaluatePatientInteractions,
  type InteractionCheckResult,
} from "./interactions";
import { updatePatientSettings } from "./settings-service";

export type ToolChannel = "whatsapp" | "web" | "web_assistant";
export interface ToolOptions {
  channel?: ToolChannel;
  identityId?: string | null;
}

export interface PatientToolContext {
  userId: string;
  patientId: string;
  homeOrgId: string | null;
  patientName: string;
  firstName: string;
  timezone: string;
  reminderPreferences: ReminderPreferences;
}

export interface TodayDose {
  instanceId: string;
  scheduleId: string;
  medicationId: string;
  orgId: string;
  medicationName: string;
  strength: string;
  dose: string;
  frequency: string | null;
  dueAt: string;
  localTime: string;
  localTimeLabel: string;
  takenAt: string | null;
  skippedAt: string | null;
  statusRaw: string;
}

export interface MedicationSummary {
  id: string;
  medicationName: string;
  strength: string;
  dose: string;
  frequency: string | null;
  durationText: string | null;
  isPrn: boolean;
  sourceType: string | null;
  verificationState: string | null;
}

export interface AppointmentSummary {
  id: string;
  roomLabel: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
}

export interface ShareSummary {
  id: string;
  recipientLabel: string;
  status: "active" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
  revokedAt: string | null;
  sharePath: string;
  shareUrl: string;
}

export interface TimelineEventSummary {
  id: string;
  category: "prescription" | "medication" | "reminder" | "visit";
  title: string;
  summary: string;
  dateLabel: string;
  sortAt: string;
}

export interface HealthMetricsSummary {
  timezone: string;
  today: {
    metricDate: string;
    steps: number | null;
    heartRateBpm: number | null;
    caloriesKcal: number | null;
    activeMinutes: number | null;
    distanceKm: number | null;
    sleepHours: number | null;
    syncedAt: string | null;
  } | null;
  latest: {
    metricDate: string;
    steps: number | null;
    heartRateBpm: number | null;
    caloriesKcal: number | null;
    activeMinutes: number | null;
    distanceKm: number | null;
    sleepHours: number | null;
    syncedAt: string | null;
  } | null;
}

export interface LabReportSummary {
  id: string;
  title: string;
  labName: string | null;
  doctorName: string | null;
  reportDate: string | null;
  status: string;
  createdAt: string;
}

function firstRel<T = Record<string, unknown>>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  if (value && typeof value === "object") return value as T;
  return null;
}

function channelOf(options?: ToolOptions): ToolChannel {
  return options?.channel ?? "web";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error.";
}

async function requireAdmin(): Promise<SupabaseAdminClient | null> {
  return createSupabaseAdminClient();
}

export async function loadPatientContext(
  userId: string,
): Promise<PatientToolContext | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const [{ data: profile }, { data: patient }] = await Promise.all([
    admin
      .from("profiles")
      .select("full_name, timezone, reminder_preferences")
      .eq("id", userId)
      .maybeSingle(),
    admin
      .from("patient_profiles")
      .select("id, display_name, home_org_id")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (!profile || !patient?.id) return null;
  const fullName =
    String(profile.full_name || patient.display_name || "Patient").trim() ||
    "Patient";

  return {
    userId,
    patientId: patient.id as string,
    homeOrgId: (patient.home_org_id as string | null) ?? null,
    patientName: fullName,
    firstName: fullName.split(/\s+/)[0] || "Patient",
    timezone: (profile.timezone as string) || "UTC",
    reminderPreferences: normalizeReminderPreferences(
      profile.reminder_preferences,
    ),
  };
}

export function doseDisplayName(
  dose: Pick<TodayDose, "medicationName" | "strength">,
): string {
  return dose.strength
    ? `${dose.medicationName} ${dose.strength}`
    : dose.medicationName;
}

function matchesDoseQuery(
  dose: TodayDose,
  query: string,
  prefs: ReminderPreferences,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (dose.medicationName.toLowerCase().includes(q)) return true;
  const parsedTime = parseTimeExpression(q);
  if (parsedTime && parsedTime === dose.localTime) return true;
  if (dose.localTime === q) return true;

  const slotMap: Record<string, keyof ReminderPreferences> = {
    morning: "morning",
    afternoon: "afternoon",
    evening: "evening",
    night: "bedtime",
    bedtime: "bedtime",
  };
  const slot = slotMap[q];
  if (slot && prefs[slot] === dose.localTime) return true;
  return false;
}

function sortDoses(doses: TodayDose[]): TodayDose[] {
  return doses.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

/** Today's scheduled doses with taken/skipped state in the patient's timezone. */
export async function getTodayDoses(
  ctx: PatientToolContext,
  now: Date = new Date(),
): Promise<TodayDose[]> {
  const admin = await requireAdmin();
  if (!admin) return [];

  const range = getLocalDayRangeIso(ctx.timezone, now);
  const { data: instances, error } = await admin
    .from("reminder_instances")
    .select(
      "id, due_at, status, local_occurrence_key, skipped_at, schedule_id, org_id, reminder_schedules!inner(status, timezone, local_times, medications(id, medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, is_prn, is_active, prescription_id))",
    )
    .eq("patient_id", ctx.patientId)
    .in("status", ["pending", "claimed", "sent", "superseded"])
    .gte("due_at", range.startIso)
    .lt("due_at", range.endIso)
    .order("due_at", { ascending: true })
    .limit(200);

  if (error) {
    console.error("[patient-tools] getTodayDoses failed", {
      code: error.code,
    });
    return [];
  }

  const mapped: TodayDose[] = [];
  for (const rawRow of (instances ?? []) as unknown as Array<
    Record<string, unknown>
  >) {
    const sched = firstRel<Record<string, unknown>>(rawRow.reminder_schedules);
    if (!sched || sched.status !== "active") continue;
    const med = firstRel<Record<string, unknown>>(sched.medications);
    if (!med || med.is_active === false || !med.prescription_id) continue;

    const skippedAt = (rawRow.skipped_at as string | null) ?? null;
    if (rawRow.status === "superseded" && !skippedAt) continue;

    const occurrenceKey = String(rawRow.local_occurrence_key ?? "");
    const occurrenceTime = occurrenceKey.split("T")[1]?.slice(0, 5) ?? "";
    const localTimes = Array.isArray(sched.local_times)
      ? (sched.local_times as unknown[])
      : [];
    const matchesSchedule = localTimes.some(
      (t) => typeof t === "string" && t.slice(0, 5) === occurrenceTime,
    );
    if (!matchesSchedule) continue;

    const dueAt = String(rawRow.due_at);
    mapped.push({
      instanceId: String(rawRow.id),
      scheduleId: String(rawRow.schedule_id),
      medicationId: String(med.id),
      orgId: String(rawRow.org_id),
      medicationName: (med.medication_name as string | null) || "Medication",
      strength: [med.strength_value, med.strength_unit]
        .filter(Boolean)
        .join(" "),
      dose: [med.dose_value, med.dose_unit].filter(Boolean).join(" "),
      frequency: (med.frequency as string | null) ?? null,
      dueAt,
      localTime: getLocalTimeHHMM(new Date(dueAt), ctx.timezone),
      localTimeLabel: formatLocalTime(dueAt, ctx.timezone),
      takenAt: null,
      skippedAt,
      statusRaw: String(rawRow.status),
    });
  }

  if (mapped.length === 0) return [];

  const { data: intakeEvents } = await admin
    .from("reminder_intake_events")
    .select("reminder_instance_id, recorded_at")
    .eq("patient_id", ctx.patientId)
    .in(
      "reminder_instance_id",
      mapped.map((d) => d.instanceId),
    );
  const takenMap = new Map<string, string>();
  for (const ev of intakeEvents ?? []) {
    const id = String(ev.reminder_instance_id);
    if (!takenMap.has(id)) takenMap.set(id, String(ev.recorded_at));
  }
  for (const dose of mapped) {
    dose.takenAt = takenMap.get(dose.instanceId) ?? null;
  }

  return sortDoses(mapped);
}

export interface DoseActionResult {
  ok: boolean;
  reason?:
    | "not_found"
    | "ambiguous"
    | "already_taken"
    | "already_skipped"
    | "skipped"
    | "invalid"
    | "error"
    | "no_profile";
  message: string;
  dose?: TodayDose;
  candidates?: TodayDose[];
}

const doseSelectorSchema = z.object({
  instanceId: z.string().uuid().optional(),
  query: z.string().trim().max(120).optional(),
});

async function resolveTargetDose(
  ctx: PatientToolContext,
  args: { instanceId?: string; query?: string },
  action: "take" | "skip",
): Promise<
  | { ok: true; dose: TodayDose }
  | { ok: false; result: DoseActionResult }
> {
  const doses = await getTodayDoses(ctx);
  const existing = args.instanceId
    ? doses.find((d) => d.instanceId === args.instanceId)
    : undefined;
  if (args.instanceId) {
    if (!existing) {
      return {
        ok: false,
        result: {
          ok: false,
          reason: "not_found",
          message: "No matching dose found for today.",
        },
      };
    }
    if (existing.takenAt) {
      return {
        ok: false,
        result: {
          ok: false,
          reason: "already_taken",
          message: `${doseDisplayName(existing)} is already marked as taken.`,
          dose: existing,
        },
      };
    }
    if (existing.skippedAt) {
      return {
        ok: false,
        result: {
          ok: false,
          reason: "already_skipped",
          message: `${doseDisplayName(existing)} is already marked as skipped.`,
          dose: existing,
        },
      };
    }
    return { ok: true, dose: existing };
  }

  const actionable = doses.filter((d) => !d.takenAt && !d.skippedAt);
  const query = args.query?.trim();
  let matches = query
    ? actionable.filter((d) =>
        matchesDoseQuery(d, query, ctx.reminderPreferences),
      )
    : actionable;

  if (query && matches.length === 0) {
    const taken = doses.find(
      (d) =>
        d.takenAt && matchesDoseQuery(d, query, ctx.reminderPreferences),
    );
    if (taken) {
      return {
        ok: false,
        result: {
          ok: false,
          reason: "already_taken",
          message: `${doseDisplayName(taken)} is already marked as taken.`,
          dose: taken,
        },
      };
    }
    const skipped = doses.find(
      (d) =>
        d.skippedAt && matchesDoseQuery(d, query, ctx.reminderPreferences),
    );
    if (skipped) {
      return {
        ok: false,
        result: {
          ok: false,
          reason: "already_skipped",
          message: `${doseDisplayName(skipped)} is already marked as skipped.`,
          dose: skipped,
        },
      };
    }
  }

  if (matches.length === 0) {
    return {
      ok: false,
      result: {
        ok: false,
        reason: "not_found",
        message:
          action === "take"
            ? "No pending doses left today."
            : "No pending doses available to skip today.",
      },
    };
  }

  if (query && matches.length > 1) {
    // De-duplicate repeated occurrence display for the same medication/time.
    const unique = Array.from(
      new Map(matches.map((m) => [m.instanceId, m])).values(),
    );
    if (unique.length > 1) {
      return {
        ok: false,
        result: {
          ok: false,
          reason: "ambiguous",
          message: "More than one dose matches. Which one did you mean?",
          candidates: unique,
        },
      };
    }
    matches = unique;
  }

  return { ok: true, dose: matches[0]! };
}

export async function markDoseTaken(
  ctx: PatientToolContext,
  args: { instanceId?: string; query?: string },
  options?: ToolOptions,
): Promise<DoseActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, reason: "error", message: "Unavailable." };

  const parsed = doseSelectorSchema.safeParse(args);
  if (!parsed.success) {
    return { ok: false, reason: "invalid", message: "Invalid dose request." };
  }
  const target = await resolveTargetDose(ctx, parsed.data, "take");
  if (!target.ok) return target.result;
  const dose = target.dose;
  const nowIso = new Date().toISOString();

  const { error } = await admin
    .from("reminder_intake_events")
    .upsert(
      {
        reminder_instance_id: dose.instanceId,
        patient_id: ctx.patientId,
      },
      {
        onConflict: "reminder_instance_id,patient_id",
        ignoreDuplicates: true,
      },
    );
  if (error) {
    console.error("[patient-tools] markDoseTaken failed", {
      code: error.code,
    });
    return { ok: false, reason: "error", message: "Could not record that dose." };
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "MEDICATION_DOSE_TAKEN",
    targetType: "reminder_instance",
    targetId: dose.instanceId,
    metadata: {
      channel: channelOf(options),
      local_time: dose.localTime,
    },
  });

  return {
    ok: true,
    message: `Marked ${doseDisplayName(dose)} as taken.`,
    dose: { ...dose, takenAt: nowIso },
  };
}

export async function skipDose(
  ctx: PatientToolContext,
  args: { instanceId?: string; query?: string },
  options?: ToolOptions,
): Promise<DoseActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, reason: "error", message: "Unavailable." };

  const parsed = doseSelectorSchema.safeParse(args);
  if (!parsed.success) {
    return { ok: false, reason: "invalid", message: "Invalid dose request." };
  }
  const target = await resolveTargetDose(ctx, parsed.data, "skip");
  if (!target.ok) return target.result;
  const dose = target.dose;
  if (dose.takenAt) {
    return {
      ok: false,
      reason: "already_taken",
      message: `${doseDisplayName(dose)} is already marked as taken.`,
      dose,
    };
  }
  const nowIso = new Date().toISOString();
  const { data: updated, error } = await admin
    .from("reminder_instances")
    .update({
      status: "superseded",
      superseded_at: nowIso,
      skipped_at: nowIso,
    })
    .eq("id", dose.instanceId)
    .eq("patient_id", ctx.patientId)
    .select("id")
    .maybeSingle();

  if (error || !updated) {
    return { ok: false, reason: "error", message: "Could not skip that dose." };
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "MEDICATION_DOSE_SKIPPED",
    targetType: "reminder_instance",
    targetId: dose.instanceId,
    metadata: {
      channel: channelOf(options),
      local_time: dose.localTime,
    },
  });

  return {
    ok: true,
    message: `Marked ${doseDisplayName(dose)} as skipped.`,
    dose: { ...dose, skippedAt: nowIso },
  };
}

export interface SnoozeResult extends DoseActionResult {
  minutes?: number;
  untilIso?: string;
  untilLocalTime?: string;
  newInstanceId?: string | null;
}

export async function snoozeDose(
  ctx: PatientToolContext,
  args: { minutes: number; instanceId?: string; query?: string },
  options?: ToolOptions,
): Promise<SnoozeResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, reason: "error", message: "Unavailable." };

  const parsed = doseSelectorSchema
    .extend({ minutes: z.number().int().min(1).max(240) })
    .safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid",
      message: "Snooze minutes must be between 1 and 240.",
    };
  }

  const target = await resolveTargetDose(
    ctx,
    { instanceId: parsed.data.instanceId, query: parsed.data.query },
    "take",
  );
  if (!target.ok) return target.result;
  const dose = target.dose;
  if (dose.takenAt) {
    return {
      ok: false,
      reason: "already_taken",
      message: `${doseDisplayName(dose)} is already marked as taken.`,
      dose,
    };
  }

  const minutes = parsed.data.minutes;
  const now = new Date();
  const targetTime = new Date(now.getTime() + minutes * 60_000);
  const targetDateKey = getLocalDateKey(targetTime, ctx.timezone);
  const targetHHMM = getLocalTimeHHMM(targetTime, ctx.timezone);

  const { data: newSchedule, error: scheduleErr } = await admin
    .from("reminder_schedules")
    .insert({
      patient_id: ctx.patientId,
      org_id: dose.orgId,
      medication_id: dose.medicationId,
      timezone: ctx.timezone,
      local_times: [`${targetHHMM}:00`],
      starts_on: targetDateKey,
      ends_on: targetDateKey,
      status: "active",
      created_by: ctx.userId,
    })
    .select("id")
    .single();

  if (scheduleErr || !newSchedule) {
    return {
      ok: false,
      reason: "error",
      message: "Could not schedule a snooze reminder.",
    };
  }

  const generated = await expandReminderSchedule(
    newSchedule.id as string,
    1,
    targetDateKey,
  );
  if (generated === 0) {
    await admin.from("reminder_schedules").delete().eq("id", newSchedule.id);
    return {
      ok: false,
      reason: "error",
      message: "Could not schedule a snooze reminder.",
    };
  }

  await admin
    .from("reminder_instances")
    .update({ status: "superseded", superseded_at: now.toISOString() })
    .eq("id", dose.instanceId)
    .eq("patient_id", ctx.patientId)
    .in("status", ["pending", "claimed", "sent"]);

  const { data: newInstance } = await admin
    .from("reminder_instances")
    .select("id, due_at")
    .eq("schedule_id", newSchedule.id)
    .order("due_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  const untilIso =
    (newInstance?.due_at as string | undefined) ?? targetTime.toISOString();

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "MEDICATION_DOSE_SNOOZED",
    targetType: "reminder_instance",
    targetId: dose.instanceId,
    metadata: {
      channel: channelOf(options),
      minutes,
      local_time: dose.localTime,
    },
  });

  return {
    ok: true,
    message: `Snoozed ${doseDisplayName(dose)} for ${minutes} minutes.`,
    dose,
    minutes,
    untilIso,
    untilLocalTime: formatLocalTime(untilIso, ctx.timezone),
    newInstanceId: (newInstance?.id as string | undefined) ?? null,
  };
}

export async function getMedicationList(
  ctx: PatientToolContext,
): Promise<MedicationSummary[]> {
  const admin = await requireAdmin();
  if (!admin) return [];
  const { data } = await admin
    .from("medications")
    .select(
      "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, duration_text, is_prn, source_type, verification_state",
    )
    .eq("patient_id", ctx.patientId)
    .eq("is_active", true)
    .not("prescription_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(50);

  return ((data ?? []) as Array<Record<string, unknown>>).map((m) => ({
    id: String(m.id),
    medicationName: (m.medication_name as string | null) || "Medication",
    strength: [m.strength_value, m.strength_unit].filter(Boolean).join(" "),
    dose: [m.dose_value, m.dose_unit].filter(Boolean).join(" "),
    frequency: (m.frequency as string | null) ?? null,
    durationText: (m.duration_text as string | null) ?? null,
    isPrn: Boolean(m.is_prn),
    sourceType: (m.source_type as string | null) ?? null,
    verificationState: (m.verification_state as string | null) ?? null,
  }));
}

export interface ScheduleOverview {
  timezone: string;
  reminderPreferences: ReminderPreferences;
  schedules: Array<{
    id: string;
    medicationName: string;
    localTimes: string[];
    timezone: string;
  }>;
}

export async function getReminderSchedule(
  ctx: PatientToolContext,
): Promise<ScheduleOverview> {
  const admin = await requireAdmin();
  const schedules: ScheduleOverview["schedules"] = [];
  if (admin) {
    const todayKey = getLocalDateKey(new Date(), ctx.timezone);
    const { data } = await admin
      .from("reminder_schedules")
      .select(
        "id, timezone, local_times, starts_on, ends_on, status, medications(id, medication_name, is_active, prescription_id)",
      )
      .eq("patient_id", ctx.patientId)
      .eq("status", "active")
      .order("created_at", { ascending: true });

    for (const raw of (data ?? []) as unknown as Array<
      Record<string, unknown>
    >) {
      const endsOn = raw.ends_on as string | null;
      if (endsOn && endsOn < todayKey) continue;
      const med = firstRel<Record<string, unknown>>(raw.medications);
      if (!med || med.is_active === false || !med.prescription_id) continue;
      const times = Array.isArray(raw.local_times)
        ? (raw.local_times as unknown[])
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.slice(0, 5))
        : [];
      schedules.push({
        id: String(raw.id),
        medicationName: (med.medication_name as string | null) || "Medication",
        localTimes: times,
        timezone: (raw.timezone as string) || ctx.timezone,
      });
    }
  }
  return {
    timezone: ctx.timezone,
    reminderPreferences: ctx.reminderPreferences,
    schedules,
  };
}

export async function getUpcomingAppointments(
  ctx: PatientToolContext,
): Promise<AppointmentSummary[]> {
  const admin = await requireAdmin();
  if (!admin) return [];
  const { data } = await admin
    .from("appointments")
    .select("id, room_label, status, time_range")
    .eq("patient_id", ctx.patientId)
    .in("status", ["booked", "confirmed"])
    .order("created_at", { ascending: false })
    .limit(30);

  const now = Date.now();
  const list: AppointmentSummary[] = [];
  for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
    const range = parseTstzRange(row.time_range);
    if (!range) continue;
    if (new Date(range.end).getTime() < now) continue;
    list.push({
      id: String(row.id),
      roomLabel: (row.room_label as string | null) ?? null,
      status: String(row.status ?? "booked"),
      startsAt: range.start,
      endsAt: range.end,
    });
  }
  return list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export async function listPassportShares(
  ctx: PatientToolContext,
): Promise<ShareSummary[]> {
  const admin = await requireAdmin();
  if (!admin) return [];
  const { data } = await admin
    .from("passport_shares")
    .select(
      "id, share_token, recipient_label, expires_at, revoked_at, created_at",
    )
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(30);

  const base = getAppBaseUrl();
  return ((data ?? []) as Array<Record<string, unknown>>).map((s) => {
    const token = String(s.share_token);
    const sharePath = `/passport/${token}`;
    const share = {
      id: String(s.id),
      recipientLabel:
        (s.recipient_label as string | null) || "Visiting clinician",
      expiresAt: String(s.expires_at),
      revokedAt: (s.revoked_at as string | null) ?? null,
      createdAt: String(s.created_at),
    };
    return {
      ...share,
      status: formatShareStatus({
        recipient_label: share.recipientLabel,
        expires_at: share.expiresAt,
        revoked_at: share.revokedAt,
      }),
      sharePath,
      shareUrl: `${base}${sharePath}`,
    };
  });
}

const toolShareInputSchema = z.object({
  recipientLabel: z.string().trim().max(120).optional().nullable(),
  expiresInHours: z.number().min(1).max(720).optional(),
  includePrescriptions: z.boolean().optional(),
  includeLabReports: z.boolean().optional(),
  includeMedications: z.boolean().optional(),
});

export interface CreateShareResult {
  ok: boolean;
  message: string;
  shareId?: string;
  sharePath?: string;
  shareUrl?: string;
  expiresAt?: string;
  recipientLabel?: string;
  counts?: { prescriptions: number; labReports: number; medications: number };
}

export async function createPassportShareLink(
  ctx: PatientToolContext,
  rawInput: unknown,
  options?: ToolOptions,
): Promise<CreateShareResult> {
  const admin = await requireAdmin();
  if (!admin) {
    return { ok: false, message: "Server storage is not configured." };
  }
  const parsed = toolShareInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Invalid share link request.",
    };
  }
  const input = parsed.data;
  const includeRx = input.includePrescriptions !== false;
  const includeLabs = input.includeLabReports !== false;
  const includeMeds = input.includeMedications !== false;
  const hours = Math.min(Math.max(input.expiresInHours ?? 24, 1), 720);
  const recipientLabel =
    input.recipientLabel && input.recipientLabel.trim()
      ? input.recipientLabel.trim().slice(0, 120)
      : "Visiting clinician";

  const [{ data: prescriptions }, { data: labReports }, { data: meds }] =
    await Promise.all([
      includeRx
        ? admin
            .from("prescriptions")
            .select("id")
            .eq("patient_id", ctx.patientId)
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [] as Array<{ id: string }> }),
      includeLabs
        ? admin
            .from("lab_reports")
            .select("id")
            .eq("patient_id", ctx.patientId)
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [] as Array<{ id: string }> }),
      includeMeds
        ? admin
            .from("medications")
            .select("id")
            .eq("patient_id", ctx.patientId)
            .eq("is_active", true)
            .not("prescription_id", "is", null)
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [] as Array<{ id: string }> }),
    ]);

  const selectedPrescriptions = (prescriptions ?? []).map((p) =>
    String((p as { id: string }).id),
  );
  const selectedLabReports = (labReports ?? []).map((l) =>
    String((l as { id: string }).id),
  );
  const selectedMedications = (meds ?? []).map((m) =>
    String((m as { id: string }).id),
  );
  const totalSelected =
    selectedPrescriptions.length +
    selectedLabReports.length +
    selectedMedications.length;

  if (totalSelected === 0) {
    return { ok: false, message: "No records available to share." };
  }

  const token = randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + hours * 3_600_000).toISOString();
  const { data: share, error } = await admin
    .from("passport_shares")
    .insert({
      patient_id: ctx.patientId,
      user_id: ctx.userId,
      share_token: token,
      recipient_label: recipientLabel,
      selected_prescriptions: selectedPrescriptions,
      selected_lab_reports: selectedLabReports,
      selected_medications: selectedMedications,
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (error || !share) {
    return { ok: false, message: error?.message ?? "Failed to create share link." };
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "PASSPORT_SHARE_CREATED",
    targetType: "passport_share",
    targetId: String(share.id),
    metadata: {
      channel: channelOf(options),
      expires_at: expiresAt,
      record_count: totalSelected,
    },
  });

  const sharePath = `/passport/${token}`;
  return {
    ok: true,
    message: "Health Passport share link created.",
    shareId: String(share.id),
    sharePath,
    shareUrl: `${getAppBaseUrl()}${sharePath}`,
    expiresAt,
    recipientLabel,
    counts: {
      prescriptions: selectedPrescriptions.length,
      labReports: selectedLabReports.length,
      medications: selectedMedications.length,
    },
  };
}

export async function revokePassportShare(
  ctx: PatientToolContext,
  shareId: string,
  options?: ToolOptions,
): Promise<{ ok: boolean; message: string; recipientLabel?: string }> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Unavailable." };
  const parsedId = z.string().uuid().safeParse(shareId);
  if (!parsedId.success) {
    return { ok: false, message: "Share link not found." };
  }
  const { data: updated, error } = await admin
    .from("passport_shares")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .eq("user_id", ctx.userId)
    .is("revoked_at", null)
    .select("id, recipient_label")
    .maybeSingle();

  if (error || !updated) {
    return { ok: false, message: "Share link not found or already revoked." };
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "PASSPORT_SHARE_REVOKED",
    targetType: "passport_share",
    targetId: String(updated.id),
    metadata: { channel: channelOf(options) },
  });

  return {
    ok: true,
    message: "Share link revoked.",
    recipientLabel:
      (updated.recipient_label as string | null) ?? "Visiting clinician",
  };
}

export interface SettingsUpdateResult {
  ok: boolean;
  message: string;
  timezone?: string;
  reminderPreferences?: ReminderPreferences;
  updatedSchedules?: number;
  status?: number;
}

const reminderPatchSchema = z
  .object({
    morning: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format.")
      .optional(),
    afternoon: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format.")
      .optional(),
    evening: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format.")
      .optional(),
    bedtime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format.")
      .optional(),
  })
  .refine(
    (v) => Object.values(v).some((x) => typeof x === "string"),
    "Provide at least one reminder time.",
  );

export async function updateReminderTimes(
  userId: string,
  patch: Partial<ReminderPreferences>,
  options?: ToolOptions,
): Promise<SettingsUpdateResult> {
  const parsed = reminderPatchSchema.safeParse(patch);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      message:
        parsed.error.issues[0]?.message ?? "Invalid reminder times.",
    };
  }
  try {
    const result = await updatePatientSettings(
      userId,
      { reminderPreferences: parsed.data },
      { channel: channelOf(options) },
    );
    return {
      ok: true,
      message: "Reminder times updated.",
      timezone: result.timezone,
      reminderPreferences: result.reminderPreferences,
      updatedSchedules: result.updatedSchedules,
    };
  } catch (err) {
    if (err instanceof Error && "status" in err) {
      return {
        ok: false,
        status: (err as { status: number }).status,
        message: err.message,
      };
    }
    return { ok: false, message: errorMessage(err) };
  }
}

export async function setPatientTimezone(
  userId: string,
  timezone: string,
  options?: ToolOptions,
): Promise<SettingsUpdateResult> {
  const parsed = ianaTimezoneSchema.safeParse(timezone.trim());
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      message:
        parsed.error.issues[0]?.message ?? "Invalid IANA time zone.",
    };
  }
  try {
    const result = await updatePatientSettings(
      userId,
      { timezone: parsed.data },
      { channel: channelOf(options) },
    );
    return {
      ok: true,
      message: "Time zone updated.",
      timezone: result.timezone,
      reminderPreferences: result.reminderPreferences,
      updatedSchedules: result.updatedSchedules,
    };
  } catch (err) {
    if (err instanceof Error && "status" in err) {
      return {
        ok: false,
        status: (err as { status: number }).status,
        message: err.message,
      };
    }
    return { ok: false, message: errorMessage(err) };
  }
}

const medicationUpdateSchema = z
  .object({
    medicationId: z.string().uuid(),
    medicationName: z.string().trim().min(1).max(200).optional(),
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
      v.medicationName !== undefined ||
      v.strengthValue !== undefined ||
      v.strengthUnit !== undefined ||
      v.doseValue !== undefined ||
      v.doseUnit !== undefined ||
      v.route !== undefined ||
      v.frequency !== undefined ||
      v.durationText !== undefined ||
      v.originalDirections !== undefined ||
      v.isPrn !== undefined,
    "Provide at least one field to update.",
  );

export interface MedicationMutationResult {
  ok: boolean;
  message: string;
  medicationId?: string;
  name?: string;
  localTimes?: string[];
  remindersRebuilt?: boolean;
}

export async function updateMedication(
  ctx: PatientToolContext,
  rawInput: unknown,
  options?: ToolOptions,
): Promise<MedicationMutationResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Unavailable." };
  const parsed = medicationUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid medication update.",
    };
  }
  const input = parsed.data;

  const { data: existing } = await admin
    .from("medications")
    .select(
      "id, patient_id, org_id, medication_name, frequency, is_prn, is_active",
    )
    .eq("id", input.medicationId)
    .eq("patient_id", ctx.patientId)
    .maybeSingle();
  if (!existing || existing.is_active === false) {
    return { ok: false, message: "Medication not found." };
  }

  const updates: Record<string, unknown> = {};
  if (input.medicationName !== undefined) updates.medication_name = input.medicationName;
  if (input.strengthValue !== undefined) updates.strength_value = input.strengthValue;
  if (input.strengthUnit !== undefined) updates.strength_unit = input.strengthUnit;
  if (input.doseValue !== undefined) updates.dose_value = input.doseValue;
  if (input.doseUnit !== undefined) updates.dose_unit = input.doseUnit;
  if (input.route !== undefined) updates.route = input.route;
  if (input.frequency !== undefined) updates.frequency = input.frequency;
  if (input.durationText !== undefined) updates.duration_text = input.durationText;
  if (input.originalDirections !== undefined) {
    updates.original_directions = input.originalDirections;
  }
  if (input.isPrn !== undefined) {
    updates.is_prn = input.isPrn;
    updates.active_for_reminders = !input.isPrn;
  }

  const { error: updateErr } = await admin
    .from("medications")
    .update(updates)
    .eq("id", input.medicationId)
    .eq("patient_id", ctx.patientId);
  if (updateErr) {
    return { ok: false, message: "Could not update medication." };
  }

  const scheduleAffecting =
    input.frequency !== undefined || input.isPrn !== undefined;
  let localTimes: string[] = [];
  let remindersRebuilt = false;

  if (scheduleAffecting) {
    const nextFrequency =
      input.frequency !== undefined
        ? input.frequency
        : ((existing.frequency as string | null) ?? null);
    const nextIsPrn =
      input.isPrn !== undefined
        ? input.isPrn
        : Boolean(existing.is_prn);

    const { data: activeSchedules } = await admin
      .from("reminder_schedules")
      .select("id")
      .eq("medication_id", input.medicationId)
      .eq("status", "active");
    for (const sched of activeSchedules ?? []) {
      await admin.rpc("supersede_pending_reminders", {
        p_schedule_id: sched.id,
      });
      await admin
        .from("reminder_schedules")
        .update({ status: "superseded" })
        .eq("id", sched.id);
    }

    if (!nextIsPrn) {
      localTimes = resolveTimesFromFrequency(
        nextFrequency,
        nextIsPrn,
        ctx.reminderPreferences,
      );
      if (localTimes.length > 0) {
        const { data: insertedSchedule } = await admin
          .from("reminder_schedules")
          .insert({
            patient_id: ctx.patientId,
            org_id: existing.org_id,
            medication_id: input.medicationId,
            timezone: ctx.timezone,
            local_times: localTimes.map((t) => `${t}:00`),
            status: "active",
            created_by: ctx.userId,
          })
          .select("id")
          .single();
        if (insertedSchedule?.id) {
          await expandReminderSchedule(insertedSchedule.id as string);
        }
      }
    }
    remindersRebuilt = true;
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "MEDICATION_UPDATED",
    targetType: "medication",
    targetId: input.medicationId,
    metadata: {
      channel: channelOf(options),
      changed_fields: Object.keys(updates),
    },
  });

  return {
    ok: true,
    message: "Medication updated.",
    medicationId: input.medicationId,
    name:
      input.medicationName ??
      (existing.medication_name as string | null) ??
      "Medication",
    localTimes,
    remindersRebuilt,
  };
}

export async function deleteMedication(
  ctx: PatientToolContext,
  medicationId: string,
  options?: ToolOptions,
): Promise<MedicationMutationResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Unavailable." };
  const parsedId = z.string().uuid().safeParse(medicationId);
  if (!parsedId.success) return { ok: false, message: "Medication not found." };

  const { data: existing } = await admin
    .from("medications")
    .select("id, patient_id, medication_name, is_active")
    .eq("id", parsedId.data)
    .eq("patient_id", ctx.patientId)
    .maybeSingle();
  if (!existing || existing.is_active === false) {
    return { ok: false, message: "Medication not found." };
  }

  const { error: updateErr } = await admin
    .from("medications")
    .update({ is_active: false, active_for_reminders: false })
    .eq("id", parsedId.data)
    .eq("patient_id", ctx.patientId);
  if (updateErr) {
    return { ok: false, message: "Could not remove medication." };
  }

  const { data: activeSchedules } = await admin
    .from("reminder_schedules")
    .select("id")
    .eq("medication_id", parsedId.data)
    .eq("status", "active");
  for (const sched of activeSchedules ?? []) {
    await admin.rpc("supersede_pending_reminders", {
      p_schedule_id: sched.id,
    });
    await admin
      .from("reminder_schedules")
      .update({ status: "superseded" })
      .eq("id", sched.id);
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "MEDICATION_DELETED",
    targetType: "medication",
    targetId: parsedId.data,
    metadata: { channel: channelOf(options) },
  });

  return {
    ok: true,
    message: "Medication removed.",
    medicationId: parsedId.data,
    name: (existing.medication_name as string | null) ?? "Medication",
  };
}

const appointmentCreateSchema = z.object({
  startsAtIso: z.string().datetime(),
  endsAtIso: z.string().datetime(),
  roomLabel: z.string().trim().max(120).optional(),
  clinicianUserId: z.string().uuid().optional(),
});

export interface AppointmentMutationResult {
  ok: boolean;
  message: string;
  appointmentId?: string;
  roomLabel?: string | null;
  startsAt?: string;
  endsAt?: string;
}

export async function createAppointment(
  ctx: PatientToolContext,
  rawInput: unknown,
  options?: ToolOptions,
): Promise<AppointmentMutationResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Unavailable." };
  const parsed = appointmentCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Invalid appointment request.",
    };
  }
  const input = parsed.data;
  if (new Date(input.startsAtIso) >= new Date(input.endsAtIso)) {
    return { ok: false, message: "Appointment end time must be after start time." };
  }
  if (!ctx.homeOrgId) {
    return {
      ok: false,
      message: "No clinic organization is assigned to your account.",
    };
  }

  let clinicianUserId = input.clinicianUserId ?? null;
  if (clinicianUserId) {
    const { data: membership } = await admin
      .from("org_memberships")
      .select("user_id")
      .eq("org_id", ctx.homeOrgId)
      .eq("user_id", clinicianUserId)
      .eq("role", "clinician")
      .eq("active", true)
      .maybeSingle();
    if (!membership) {
      return { ok: false, message: "Selected clinician is not available." };
    }
  } else {
    const { data: clinician } = await admin
      .from("org_memberships")
      .select("user_id")
      .eq("org_id", ctx.homeOrgId)
      .eq("role", "clinician")
      .eq("active", true)
      .limit(1)
      .maybeSingle();
    clinicianUserId = (clinician?.user_id as string | undefined) ?? null;
  }
  if (!clinicianUserId) {
    return {
      ok: false,
      message:
        "No clinic clinician is available for online booking. Please book on the website or contact your clinic.",
    };
  }

  const roomLabel = input.roomLabel?.trim() || "Clinic appointment";
  const { data: inserted, error } = await admin
    .from("appointments")
    .insert({
      org_id: ctx.homeOrgId,
      patient_id: ctx.patientId,
      clinician_user_id: clinicianUserId,
      room_label: roomLabel,
      time_range: `[${input.startsAtIso},${input.endsAtIso})`,
      status: "booked",
      created_by: ctx.userId,
    })
    .select("id")
    .single();

  if (error || !inserted) {
    if (error?.code === "23P01") {
      return {
        ok: false,
        message:
          "That time slot is already booked with this clinician. Please choose another time.",
      };
    }
    return { ok: false, message: "Could not create appointment." };
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "APPOINTMENT_CREATED",
    targetType: "appointment",
    targetId: String(inserted.id),
    metadata: {
      channel: channelOf(options),
      starts_at: input.startsAtIso,
    },
  });

  return {
    ok: true,
    message: "Appointment booked.",
    appointmentId: String(inserted.id),
    roomLabel,
    startsAt: input.startsAtIso,
    endsAt: input.endsAtIso,
  };
}

export async function cancelAppointment(
  ctx: PatientToolContext,
  appointmentId: string,
  options?: ToolOptions,
): Promise<AppointmentMutationResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Unavailable." };
  const parsedId = z.string().uuid().safeParse(appointmentId);
  if (!parsedId.success) {
    return { ok: false, message: "Appointment not found." };
  }
  const { data: appt } = await admin
    .from("appointments")
    .select("id, patient_id, org_id, room_label, status")
    .eq("id", parsedId.data)
    .eq("patient_id", ctx.patientId)
    .maybeSingle();
  if (!appt || !["booked", "confirmed"].includes(String(appt.status))) {
    return { ok: false, message: "Upcoming appointment not found." };
  }

  const { error } = await admin
    .from("appointments")
    .update({ status: "cancelled" })
    .eq("id", parsedId.data)
    .eq("patient_id", ctx.patientId);
  if (error) {
    return { ok: false, message: "Could not cancel appointment." };
  }

  const { data: schedules } = await admin
    .from("reminder_schedules")
    .select("id")
    .eq("appointment_id", parsedId.data)
    .eq("status", "active");
  for (const sched of schedules ?? []) {
    await admin.rpc("supersede_pending_reminders", {
      p_schedule_id: sched.id,
    });
    await admin
      .from("reminder_schedules")
      .update({ status: "superseded" })
      .eq("id", sched.id);
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "APPOINTMENT_CANCELLED",
    targetType: "appointment",
    targetId: parsedId.data,
    metadata: { channel: channelOf(options) },
  });

  return {
    ok: true,
    message: "Appointment cancelled.",
    appointmentId: parsedId.data,
    roomLabel: (appt.room_label as string | null) ?? null,
  };
}

export async function checkInteractions(
  ctx: PatientToolContext,
): Promise<InteractionCheckResult> {
  return evaluatePatientInteractions({
    id: ctx.patientId,
    home_org_id: ctx.homeOrgId,
  });
}

function formatEventDate(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export async function getTimelineSummary(
  ctx: PatientToolContext,
): Promise<TimelineEventSummary[]> {
  const admin = await requireAdmin();
  if (!admin) return [];
  const [{ data: prescriptions }, { data: medications }, { data: deliveries }, { data: appointments }] =
    await Promise.all([
      admin
        .from("prescriptions")
        .select("id, reference_code, scan_type, status, source_type, created_at")
        .eq("patient_id", ctx.patientId)
        .order("created_at", { ascending: false })
        .limit(8),
      admin
        .from("medications")
        .select(
          "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, frequency, source_type, verification_state, created_at",
        )
        .eq("patient_id", ctx.patientId)
        .eq("is_active", true)
        .not("prescription_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(8),
      admin
        .from("reminder_deliveries")
        .select("id, channel, payload_summary, delivered_at")
        .eq("patient_id", ctx.patientId)
        .order("delivered_at", { ascending: false })
        .limit(8),
      admin
        .from("appointments")
        .select("id, room_label, time_range, status, created_at")
        .eq("patient_id", ctx.patientId)
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

  const events: TimelineEventSummary[] = [
    ...((prescriptions ?? []) as Array<Record<string, unknown>>).map((p) => {
      const createdAt = String(p.created_at);
      return {
        id: `rx-${p.id}`,
        category: "prescription" as const,
        title: `${(p.reference_code as string | null) || "Prescription"} (${p.status})`,
        summary: `${(p.scan_type as string | null) || "unknown"} scan · ${p.source_type}`,
        dateLabel: formatEventDate(createdAt, ctx.timezone),
        sortAt: createdAt,
      };
    }),
    ...((medications ?? []) as Array<Record<string, unknown>>).map((m) => {
      const createdAt = String(m.created_at);
      const strength = [m.strength_value, m.strength_unit]
        .filter(Boolean)
        .join(" ");
      const dose = [m.dose_value, m.dose_unit].filter(Boolean).join(" ");
      return {
        id: `med-${m.id}`,
        category: "medication" as const,
        title: `${(m.medication_name as string | null) || "Medication"}${strength ? ` ${strength}` : ""}`,
        summary: `${dose ? `${dose} · ` : ""}${(m.frequency as string | null) || "Unconfirmed"}`,
        dateLabel: formatEventDate(createdAt, ctx.timezone),
        sortAt: createdAt,
      };
    }),
    ...((deliveries ?? []) as Array<Record<string, unknown>>).map((d) => {
      const deliveredAt = String(d.delivered_at);
      return {
        id: `del-${d.id}`,
        category: "reminder" as const,
        title: `Reminder delivered (${d.channel})`,
        summary: String(d.payload_summary ?? ""),
        dateLabel: formatEventDate(deliveredAt, ctx.timezone),
        sortAt: deliveredAt,
      };
    }),
    ...((appointments ?? []) as Array<Record<string, unknown>>).map((a) => {
      const createdAt = String(a.created_at);
      const range = parseTstzRange(a.time_range);
      return {
        id: `appt-${a.id}`,
        category: "visit" as const,
        title: `Clinic visit (${a.status})`,
        summary: `${(a.room_label as string | null) || "Clinic appointment"}${range ? ` · ${formatEventDate(range.start, ctx.timezone)}` : ""}`,
        dateLabel: formatEventDate(createdAt, ctx.timezone),
        sortAt: createdAt,
      };
    }),
  ];

  return events
    .sort((a, b) => b.sortAt.localeCompare(a.sortAt))
    .slice(0, 8);
}

interface MetricRow {
  metric_date: string;
  steps: number | null;
  heart_rate_bpm: number | null;
  calories_kcal: number | null;
  active_minutes: number | null;
  distance_meters: number | string | null;
  sleep_minutes: number | null;
  synced_at: string | null;
}

function normalizeMetric(row: MetricRow): NonNullable<HealthMetricsSummary["today"]> {
  const distanceMeters = row.distance_meters ? Number(row.distance_meters) : 0;
  const sleepMin = row.sleep_minutes ?? null;
  return {
    metricDate: row.metric_date,
    steps: row.steps ?? null,
    heartRateBpm: row.heart_rate_bpm ?? null,
    caloriesKcal: row.calories_kcal ?? null,
    activeMinutes: row.active_minutes ?? null,
    distanceKm:
      distanceMeters > 0 ? Math.round((distanceMeters / 1000) * 10) / 10 : null,
    sleepHours:
      sleepMin !== null ? Math.round((sleepMin / 60) * 10) / 10 : null,
    syncedAt: row.synced_at ?? null,
  };
}

export async function getHealthMetricsSummary(
  ctx: PatientToolContext,
): Promise<HealthMetricsSummary> {
  const admin = await requireAdmin();
  if (!admin) return { timezone: ctx.timezone, today: null, latest: null };
  const todayKey = getLocalDateKey(new Date(), ctx.timezone);
  const { data } = await admin
    .from("health_daily_metrics")
    .select(
      "metric_date, steps, heart_rate_bpm, calories_kcal, active_minutes, distance_meters, sleep_minutes, synced_at",
    )
    .eq("user_id", ctx.userId)
    .order("metric_date", { ascending: false })
    .limit(7);
  const rows = (data ?? []) as MetricRow[];
  const todayRow = rows.find((r) => r.metric_date === todayKey) ?? null;
  return {
    timezone: ctx.timezone,
    today: todayRow ? normalizeMetric(todayRow) : null,
    latest: rows[0] ? normalizeMetric(rows[0]) : null,
  };
}

export async function listLabReports(
  ctx: PatientToolContext,
): Promise<LabReportSummary[]> {
  const admin = await requireAdmin();
  if (!admin) return [];
  const { data } = await admin
    .from("lab_reports")
    .select(
      "id, report_title, lab_name, doctor_name, report_date, status, created_at",
    )
    .eq("patient_id", ctx.patientId)
    .order("created_at", { ascending: false })
    .limit(10);
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    title: (r.report_title as string | null) || "Lab report",
    labName: (r.lab_name as string | null) ?? null,
    doctorName: (r.doctor_name as string | null) ?? null,
    reportDate: (r.report_date as string | null) ?? null,
    status: String(r.status ?? "needs_review"),
    createdAt: String(r.created_at),
  }));
}

const manualMedicationSchema = z.object({
  medicationName: z.string().trim().min(1).max(200),
  strengthValue: z.string().trim().nullable().optional(),
  strengthUnit: z.string().trim().nullable().optional(),
  doseValue: z.string().trim().nullable().optional(),
  doseUnit: z.string().trim().nullable().optional(),
  frequency: z.string().trim().nullable().optional(),
  durationText: z.string().trim().nullable().optional(),
  isPrn: z.boolean().optional(),
});

export interface ManualMedicationResult {
  ok: boolean;
  message: string;
  prescriptionId?: string;
  medicationId?: string;
  localTimes?: string[];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Manual entry fallback: creates a patient-reported prescription with a
 * generated placeholder scan image so the record integrates with the normal
 * prescriptions/medications schema without an OCR upload.
 */
export async function createManualMedication(
  ctx: PatientToolContext,
  rawInput: unknown,
  options?: ToolOptions,
): Promise<ManualMedicationResult> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, message: "Unavailable." };
  if (!ctx.homeOrgId) {
    return {
      ok: false,
      message: "No clinic organization is assigned to your account.",
    };
  }
  const parsed = manualMedicationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid medicine details.",
    };
  }
  const input = parsed.data;
  const isPrn = Boolean(input.isPrn);
  const strength = [input.strengthValue, input.strengthUnit]
    .filter(Boolean)
    .join(" ");
  const dose = [input.doseValue, input.doseUnit].filter(Boolean).join(" ");
  const lines = [
    "Carefolio manual medicine entry",
    `Medicine: ${input.medicationName}${strength ? ` ${strength}` : ""}`,
    dose ? `Dose: ${dose}` : null,
    input.frequency ? `Frequency: ${input.frequency}` : null,
    input.durationText ? `Duration: ${input.durationText}` : null,
    `Entry source: WhatsApp (patient reported)`,
  ].filter((l): l is string => Boolean(l));

  const svgLines = lines
    .map(
      (line, idx) =>
        `<text x="48" y="${84 + idx * 58}" font-family="Arial, sans-serif" font-size="30" fill="#111111">${escapeXml(line)}</text>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${60 + lines.length * 58}" viewBox="0 0 1000 ${60 + lines.length * 58}"><rect width="100%" height="100%" fill="#ffffff"/>${svgLines}</svg>`;

  let png: Buffer;
  let widthPx = 1000;
  let heightPx = 60 + lines.length * 58;
  try {
    png = await sharp(Buffer.from(svg)).png().toBuffer();
    const meta = await sharp(png).metadata();
    widthPx = meta.width ?? widthPx;
    heightPx = meta.height ?? heightPx;
  } catch {
    return { ok: false, message: "Could not create the medicine record." };
  }

  const prescriptionId = randomUUID();
  const storagePath = `${ctx.homeOrgId}/${ctx.patientId}/${prescriptionId}.png`;
  const sha256Hex = createHash("sha256").update(png).digest("hex");

  const { error: uploadErr } = await admin.storage
    .from(STORAGE_BUCKET_SCANS)
    .upload(storagePath, png, { contentType: "image/png", upsert: false });
  if (uploadErr) {
    return {
      ok: false,
      message: "Could not store the medicine record scan.",
    };
  }

  const { error: rxErr } = await admin.from("prescriptions").insert({
    id: prescriptionId,
    patient_id: ctx.patientId,
    org_id: ctx.homeOrgId,
    uploaded_by: ctx.userId,
    storage_path: storagePath,
    mime_type: "image/png",
    byte_size: png.byteLength,
    width_px: widthPx,
    height_px: heightPx,
    sha256_hex: sha256Hex,
    exif_stripped: true,
    status: "approved",
    source_type: "patient_reported",
    verification_state: "unverified",
    scan_type: "unknown",
    verified_medicine_names: [input.medicationName],
    metadata: {
      channel: "whatsapp",
      manual_entry: true,
      ...(options?.identityId
        ? { whatsapp_identity_id: options.identityId }
        : {}),
    },
  });
  if (rxErr) {
    await admin.storage.from(STORAGE_BUCKET_SCANS).remove([storagePath]);
    return { ok: false, message: "Could not create the medicine record." };
  }

  const { data: medRow, error: medErr } = await admin
    .from("medications")
    .insert({
      patient_id: ctx.patientId,
      org_id: ctx.homeOrgId,
      prescription_id: prescriptionId,
      medication_name: input.medicationName,
      strength_value: input.strengthValue ?? null,
      strength_unit: input.strengthUnit ?? null,
      dose_value: input.doseValue ?? null,
      dose_unit: input.doseUnit ?? null,
      frequency: input.frequency ?? null,
      duration_text: input.durationText ?? null,
      is_prn: isPrn,
      flagged_fields: [],
      source_type: "patient_reported",
      verification_state: "unverified",
      active_for_reminders: !isPrn,
      is_active: true,
      author_user_id: ctx.userId,
      patient_verified_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (medErr || !medRow) {
    await admin.from("prescriptions").delete().eq("id", prescriptionId);
    await admin.storage.from(STORAGE_BUCKET_SCANS).remove([storagePath]);
    return { ok: false, message: "Could not save the medicine." };
  }

  let localTimes: string[] = [];
  if (!isPrn) {
    localTimes = resolveTimesFromFrequency(
      input.frequency ?? null,
      false,
      ctx.reminderPreferences,
    );
    if (localTimes.length > 0) {
      const { data: schedule } = await admin
        .from("reminder_schedules")
        .insert({
          patient_id: ctx.patientId,
          org_id: ctx.homeOrgId,
          medication_id: medRow.id,
          timezone: ctx.timezone,
          local_times: localTimes.map((t) => `${t}:00`),
          status: "active",
          created_by: ctx.userId,
        })
        .select("id")
        .single();
      if (schedule?.id) {
        await expandReminderSchedule(schedule.id as string);
      }
    }
  }

  await logWhatsAppAudit(admin, {
    userId: ctx.userId,
    orgId: ctx.homeOrgId,
    action: "PRESCRIPTION_MANUAL_CREATED",
    targetType: "prescription",
    targetId: prescriptionId,
    metadata: {
      channel: channelOf(options),
      medication_count: 1,
      reminders_activated: localTimes.length > 0 ? 1 : 0,
    },
  });

  return {
    ok: true,
    message: "Medicine added.",
    prescriptionId,
    medicationId: String(medRow.id),
    localTimes,
  };
}

/** Helper used by the web assistant route to resolve the patient context. */
export async function requirePatientContext(
  userId: string,
): Promise<PatientToolContext | null> {
  return loadPatientContext(userId);
}
