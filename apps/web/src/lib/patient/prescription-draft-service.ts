import "server-only";

import { z } from "zod";
import {
  dispatchDueReminders,
  expandReminderSchedule,
} from "@/lib/reminders/dispatcher";
import {
  normalizeReminderPreferences,
  resolveTimesFromFrequency,
} from "@/lib/reminders/frequency";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logWhatsAppAudit } from "@/lib/whatsapp/audit";

export const draftMedicationInputSchema = z.object({
  id: z.string().uuid(),
  medicationName: z.string().trim().min(1, "Medication name is required."),
  strengthValue: z.string().trim().nullable(),
  strengthUnit: z.string().trim().nullable(),
  doseValue: z.string().trim().nullable(),
  doseUnit: z.string().trim().nullable(),
  route: z.string().trim().nullable(),
  frequency: z.string().trim().nullable(),
  durationText: z.string().trim().nullable(),
  originalDirections: z.string().trim().nullable(),
  isPrn: z.boolean(),
});
export type DraftMedicationInput = z.infer<typeof draftMedicationInputSchema>;

export const draftConfirmInputSchema = z.object({
  confirm: z.boolean().optional().default(true),
  medications: z.array(draftMedicationInputSchema).min(1).optional(),
});

export interface ConfirmDraftResult {
  ok: boolean;
  status: number;
  error?: string;
  verifiedMedicineNames: string[];
  remindersActivated: number;
  scheduledInstances: number;
  reminderLocalTimes: string[];
}

export interface DraftMedicationRow {
  id: string;
  medication_name: string | null;
  strength_value: string | null;
  strength_unit: string | null;
  dose_value: string | null;
  dose_unit: string | null;
  route: string | null;
  frequency: string | null;
  duration_text: string | null;
  original_directions: string | null;
  is_prn: boolean | null;
  flagged_fields: string[] | null;
  confidence_tier: string | null;
  ocr_confidence: number | null;
  source_type: string | null;
  verification_state: string | null;
  active_for_reminders: boolean | null;
}

export function draftRowToInput(row: DraftMedicationRow): DraftMedicationInput {
  return {
    id: row.id,
    medicationName: (row.medication_name ?? "").trim(),
    strengthValue: row.strength_value ?? null,
    strengthUnit: row.strength_unit ?? null,
    doseValue: row.dose_value ?? null,
    doseUnit: row.dose_unit ?? null,
    route: row.route ?? null,
    frequency: row.frequency ?? null,
    durationText: row.duration_text ?? null,
    originalDirections: row.original_directions ?? null,
    isPrn: Boolean(row.is_prn),
  };
}

/**
 * Shared prescription draft confirmation logic, extracted from
 * PATCH /api/prescriptions/[id]/draft so the web route and WhatsApp
 * CONFIRM handler apply identical upserts, schedule expansion, and audits.
 */
export async function confirmPrescriptionDraft(
  userId: string,
  prescriptionId: string,
  input?: {
    confirm?: boolean;
    medications?: DraftMedicationInput[];
    channel?: "whatsapp" | "web" | "web_assistant";
  },
): Promise<ConfirmDraftResult> {
  const admin = createSupabaseAdminClient();
  const empty = {
    ok: false,
    verifiedMedicineNames: [] as string[],
    remindersActivated: 0,
    scheduledInstances: 0,
    reminderLocalTimes: [] as string[],
  };
  if (!admin) {
    return {
      ...empty,
      status: 503,
      error: "Supabase server environment is not configured.",
    };
  }

  const [{ data: patient }, { data: rx }] = await Promise.all([
    admin
      .from("patient_profiles")
      .select("id, home_org_id")
      .eq("user_id", userId)
      .maybeSingle(),
    admin
      .from("prescriptions")
      .select("id, org_id, patient_id")
      .eq("id", prescriptionId)
      .maybeSingle(),
  ]);

  if (!patient?.id || !rx || rx.patient_id !== patient.id) {
    return { ...empty, status: 403, error: "Forbidden or not found" };
  }

  let medsInput = input?.medications;
  if (!medsInput) {
    const { data: rows } = await admin
      .from("medications")
      .select(
        "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, route, frequency, duration_text, original_directions, is_prn, flagged_fields, confidence_tier, ocr_confidence, source_type, verification_state, active_for_reminders",
      )
      .eq("prescription_id", prescriptionId)
      .order("created_at", { ascending: true });
    medsInput = ((rows ?? []) as DraftMedicationRow[]).map(draftRowToInput);
  }

  const parsed = z.array(draftMedicationInputSchema).min(1).safeParse(medsInput);
  if (!parsed.success) {
    return {
      ...empty,
      status: 400,
      error:
        parsed.error.issues[0]?.message ??
        "Prescription has no complete medicine names to confirm. Use EDIT to fix them first.",
    };
  }
  const medications = parsed.data;
  const confirm = input?.confirm !== false;

  const { data: profileRow } = await admin
    .from("profiles")
    .select("timezone, reminder_preferences")
    .eq("id", userId)
    .maybeSingle();
  const patientTimezone = (profileRow?.timezone as string) || "UTC";
  const prefs = normalizeReminderPreferences(profileRow?.reminder_preferences);
  const verifiedAt = new Date().toISOString();
  const verifiedNames = medications.map((m) => m.medicationName);
  const medIds = medications.map((m) => m.id);

  // Verify every supplied medication belongs to this prescription.
  const { data: ownedMeds } = await admin
    .from("medications")
    .select("id")
    .eq("prescription_id", prescriptionId)
    .in("id", medIds);
  const ownedIds = new Set((ownedMeds ?? []).map((m) => m.id as string));
  if (medIds.some((id) => !ownedIds.has(id))) {
    return { ...empty, status: 403, error: "Forbidden or not found" };
  }

  const [medUpdates, { data: existingSchedules }] = await Promise.all([
    Promise.all(
      medications.map((med) =>
        admin
          .from("medications")
          .update({
            medication_name: med.medicationName,
            strength_value: med.strengthValue,
            strength_unit: med.strengthUnit,
            dose_value: med.doseValue,
            dose_unit: med.doseUnit,
            route: med.route,
            frequency: med.frequency,
            duration_text: med.durationText,
            original_directions: med.originalDirections,
            is_prn: med.isPrn,
            flagged_fields: [],
            source_type: "patient_reported",
            verification_state: "unverified",
            active_for_reminders: !med.isPrn,
            author_user_id: userId,
            ...(confirm ? { patient_verified_at: verifiedAt } : {}),
          })
          .eq("id", med.id)
          .eq("prescription_id", prescriptionId)
          .select("id"),
      ),
    ),
    admin
      .from("reminder_schedules")
      .select("id")
      .in("medication_id", medIds)
      .eq("status", "active"),
  ]);

  const firstErr = medUpdates.find((r) => r.error || (r.data?.length ?? 0) === 0);
  if (firstErr) {
    return {
      ...empty,
      status: 403,
      error: firstErr.error?.message ?? "Could not update medications.",
    };
  }

  const schedulesToInsert = medications
    .filter((med) => !med.isPrn)
    .map((med) => {
      const localTimes = resolveTimesFromFrequency(
        med.frequency,
        med.isPrn,
        prefs,
      );
      return localTimes.length > 0
        ? {
            patient_id: rx.patient_id,
            org_id: rx.org_id,
            medication_id: med.id,
            timezone: patientTimezone,
            local_times: localTimes.map((t) => `${t}:00`),
            status: "active",
            created_by: userId,
          }
        : null;
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const oldIds = (existingSchedules ?? []).map((s) => s.id as string);
  const [, insertedSchedulesRes] = await Promise.all([
    oldIds.length > 0
      ? Promise.all([
          ...oldIds.map((schedId) =>
            admin.rpc("supersede_pending_reminders", { p_schedule_id: schedId }),
          ),
          admin
            .from("reminder_schedules")
            .update({ status: "superseded" })
            .in("id", oldIds),
        ])
      : Promise.resolve(null),
    schedulesToInsert.length > 0
      ? admin.from("reminder_schedules").insert(schedulesToInsert).select("id")
      : Promise.resolve({ data: [] as Array<{ id: string }> }),
  ]);

  const newScheds = (insertedSchedulesRes.data ?? []) as Array<{ id: string }>;

  const [expandedCounts] = await Promise.all([
    Promise.all(newScheds.map((s) => expandReminderSchedule(s.id))),
    admin
      .from("prescriptions")
      .update({
        verified_medicine_names: verifiedNames,
        source_type: "patient_reported",
        status: "approved",
      })
      .eq("id", prescriptionId),
    logWhatsAppAudit(admin, {
      userId,
      orgId: rx.org_id as string,
      action: "PATIENT_VERIFIED_AND_SCHEDULED_REMINDERS",
      targetType: "prescription",
      targetId: prescriptionId,
      metadata: {
        verified_count: verifiedNames.length,
        reminders_activated: newScheds.length,
        ...(input?.channel ? { channel: input.channel } : {}),
      },
    }),
  ]);

  const scheduledInstances = expandedCounts.reduce((a, b) => a + b, 0);
  const reminderLocalTimes = Array.from(
    new Set(
      schedulesToInsert.flatMap((s) =>
        s.local_times.map((t) => t.slice(0, 5)),
      ),
    ),
  ).sort();

  void dispatchDueReminders(20, { patientId: rx.patient_id as string }).catch(
    () => null,
  );

  return {
    ok: true,
    status: 200,
    verifiedMedicineNames: verifiedNames,
    remindersActivated: newScheds.length,
    scheduledInstances,
    reminderLocalTimes,
  };
}

/** Load current draft rows for a prescription owned by the user. */
export async function getDraftPrescriptionForUser(
  userId: string,
  prescriptionId: string,
): Promise<{
  prescription: {
    id: string;
    patient_id: string;
    org_id: string;
    status: string;
    hospital_name: string | null;
    doctor_name: string | null;
    patient_name_on_rx: string | null;
    prescription_date: string | null;
    prerequisites: string[] | null;
    confidence_tier: string | null;
    metadata: Record<string, unknown>;
  } | null;
  medications: DraftMedicationRow[];
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { prescription: null, medications: [] };

  const { data: patient } = await admin
    .from("patient_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  if (!patient?.id) return { prescription: null, medications: [] };

  const { data: rx } = await admin
    .from("prescriptions")
    .select(
      "id, patient_id, org_id, status, hospital_name, doctor_name, patient_name_on_rx, prescription_date, prerequisites, confidence_tier, metadata",
    )
    .eq("id", prescriptionId)
    .eq("patient_id", patient.id)
    .maybeSingle();

  if (!rx) return { prescription: null, medications: [] };

  const { data: meds } = await admin
    .from("medications")
    .select(
      "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, route, frequency, duration_text, original_directions, is_prn, flagged_fields, confidence_tier, ocr_confidence, source_type, verification_state, active_for_reminders",
    )
    .eq("prescription_id", prescriptionId)
    .order("created_at", { ascending: true });

  return {
    prescription: {
      id: rx.id as string,
      patient_id: rx.patient_id as string,
      org_id: rx.org_id as string,
      status: rx.status as string,
      hospital_name: (rx.hospital_name as string | null) ?? null,
      doctor_name: (rx.doctor_name as string | null) ?? null,
      patient_name_on_rx: (rx.patient_name_on_rx as string | null) ?? null,
      prescription_date: (rx.prescription_date as string | null) ?? null,
      prerequisites: (rx.prerequisites as string[] | null) ?? null,
      confidence_tier: (rx.confidence_tier as string | null) ?? null,
      metadata:
        rx.metadata && typeof rx.metadata === "object"
          ? (rx.metadata as Record<string, unknown>)
          : {},
    },
    medications: (meds ?? []) as DraftMedicationRow[],
  };
}

export type DraftEditField =
  | "name"
  | "strength"
  | "dose"
  | "frequency"
  | "duration"
  | "route"
  | "prn";

const DRAFT_EDIT_FIELD_ALIASES: Record<string, DraftEditField> = {
  name: "name",
  medicine: "name",
  medication: "name",
  medication_name: "name",
  strength: "strength",
  dose: "dose",
  frequency: "frequency",
  freq: "frequency",
  duration: "duration",
  route: "route",
  prn: "prn",
  "as-needed": "prn",
};

function splitValueUnit(raw: string): { value: string; unit: string | null } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)\s*(.*)$/);
  if (match) {
    const unit = match[2]?.trim() ?? "";
    return { value: match[1]!, unit: unit || null };
  }
  return { value: trimmed, unit: null };
}

function parseBooleanValue(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "on"].includes(v)) return true;
  if (["no", "n", "false", "0", "off"].includes(v)) return false;
  return null;
}

export interface EditDraftResult {
  ok: boolean;
  status: number;
  error?: string;
  prescription?: Awaited<ReturnType<typeof getDraftPrescriptionForUser>>["prescription"];
  medications?: DraftMedicationRow[];
}

/**
 * Apply a single field edit from the WhatsApp draft review flow
 * (`EDIT <n> <field> <value>`) to a draft medication row.
 */
export async function editDraftMedication(params: {
  userId: string;
  prescriptionId: string;
  index: number; // 1-based
  field: string;
  value: string;
}): Promise<EditDraftResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return { ok: false, status: 503, error: "Supabase server environment is not configured." };
  }

  const normalizedField =
    DRAFT_EDIT_FIELD_ALIASES[params.field.trim().toLowerCase()];
  if (!normalizedField) {
    return {
      ok: false,
      status: 400,
      error:
        "Unknown field. Use one of: name, strength, dose, frequency, duration, route, prn.",
    };
  }

  const draft = await getDraftPrescriptionForUser(
    params.userId,
    params.prescriptionId,
  );
  if (!draft.prescription) {
    return { ok: false, status: 403, error: "Prescription draft not found." };
  }
  if (!Number.isInteger(params.index) || params.index < 1) {
    return { ok: false, status: 400, error: "Use the medicine number from the list, e.g. EDIT 1 frequency twice daily." };
  }
  const row = draft.medications[params.index - 1];
  if (!row) {
    return { ok: false, status: 400, error: "Medicine number not found in this prescription." };
  }

  const value = params.value.trim();
  if (!value) {
    return { ok: false, status: 400, error: "Provide a new value, e.g. EDIT 1 frequency twice daily." };
  }

  const updates: Record<string, unknown> = { flagged_fields: [] };
  switch (normalizedField) {
    case "name":
      updates.medication_name = value.slice(0, 200);
      break;
    case "strength": {
      if (["none", "clear", "unknown"].includes(value.toLowerCase())) {
        updates.strength_value = null;
        updates.strength_unit = null;
      } else {
        const { value: v, unit } = splitValueUnit(value);
        updates.strength_value = v;
        updates.strength_unit = unit ?? row.strength_unit ?? null;
      }
      break;
    }
    case "dose": {
      if (["none", "clear", "unknown"].includes(value.toLowerCase())) {
        updates.dose_value = null;
        updates.dose_unit = null;
      } else {
        const { value: v, unit } = splitValueUnit(value);
        updates.dose_value = v;
        updates.dose_unit = unit ?? row.dose_unit ?? null;
      }
      break;
    }
    case "frequency": {
      updates.frequency = value.slice(0, 120);
      const prnLike = /\b(prn|as needed|sos)\b/i.test(value);
      if (prnLike) updates.is_prn = true;
      else if (row.is_prn) updates.is_prn = false;
      break;
    }
    case "duration":
      updates.duration_text =
        ["none", "clear", "empty"].includes(value.toLowerCase()) ? null : value.slice(0, 120);
      break;
    case "route":
      updates.route = value.slice(0, 80);
      break;
    case "prn": {
      const parsed = parseBooleanValue(value);
      if (parsed === null) {
        return { ok: false, status: 400, error: "Use yes or no for PRN." };
      }
      updates.is_prn = parsed;
      break;
    }
  }

  const { data: updated, error } = await admin
    .from("medications")
    .update(updates)
    .eq("id", row.id)
    .eq("prescription_id", params.prescriptionId)
    .select("id")
    .maybeSingle();
  if (error || !updated) {
    return { ok: false, status: 500, error: "Could not update the medicine." };
  }

  const refreshed = await getDraftPrescriptionForUser(
    params.userId,
    params.prescriptionId,
  );
  return {
    ok: true,
    status: 200,
    prescription: refreshed.prescription,
    medications: refreshed.medications,
  };
}
