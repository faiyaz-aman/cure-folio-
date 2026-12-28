import { z } from "zod";

/**
 * Carefolio domain schemas (Phase 1 foundation).
 * Mirrors the authoritative contracts in docs/master-prompt.md and docs/IMPLEMENTATION_PLAN.md.
 * Database migrations & RLS enforcement arrive in Phase 3.
 */

export const userRoleSchema = z.enum([
  "patient",
  "clinician",
  "scheduler",
  "org_admin",
]);
export type UserRole = z.infer<typeof userRoleSchema>;

export const prescriptionStatusSchema = z.enum([
  "queued",
  "processing",
  "needs_review",
  "approved",
  "failed",
]);
export type PrescriptionStatus = z.infer<typeof prescriptionStatusSchema>;

export const verificationStateSchema = z.enum([
  "unverified",
  "clinician_verified",
]);
export type VerificationState = z.infer<typeof verificationStateSchema>;

export const medicationSourceSchema = z.enum([
  "ocr_draft",
  "patient_reported",
  "clinician_verified",
]);
export type MedicationSource = z.infer<typeof medicationSourceSchema>;

export const interactionCheckStatusSchema = z.enum([
  "potential_interaction_found",
  "no_match_in_dataset",
  "unable_to_check",
]);
export type InteractionCheckStatus = z.infer<typeof interactionCheckStatusSchema>;

export const reminderStatusSchema = z.enum([
  "pending",
  "claimed",
  "sent",
  "superseded",
  "failed",
]);
export type ReminderStatus = z.infer<typeof reminderStatusSchema>;

/**
 * Medication fields keep STRENGTH strictly separate from PRESCRIBED DOSE.
 * Missing clinical fields remain null/blank and flagged for review — never silently defaulted.
 */
export const medicationDraftSchema = z.object({
  medicationName: z.string().trim().min(1, "Medication name is required").nullable(),
  strengthValue: z.string().trim().nullable(),
  strengthUnit: z.string().trim().nullable(),
  doseValue: z.string().trim().nullable(),
  doseUnit: z.string().trim().nullable(),
  route: z.string().trim().nullable(),
  frequency: z.string().trim().nullable(),
  durationText: z.string().trim().nullable(),
  originalDirections: z.string().trim().nullable(),
  isPrn: z.boolean().default(false),
  sourceType: medicationSourceSchema,
  verificationState: verificationStateSchema,
  activeForReminders: z.boolean().default(false),
}).superRefine((val, ctx) => {
  if (val.activeForReminders && val.verificationState !== "clinician_verified") {
    ctx.addIssue({
      code: "custom",
      path: ["activeForReminders"],
      message: "Only a clinician-verified medication can be activated for reminders.",
    });
  }
  if (val.activeForReminders && val.isPrn) {
    ctx.addIssue({
      code: "custom",
      path: ["activeForReminders"],
      message: "As-needed (PRN) instructions must never be converted into fixed reminder times.",
    });
  }
});
export type MedicationDraft = z.infer<typeof medicationDraftSchema>;

/** Public client-side upload validation bounds (server re-validates magic bytes & pixels). */
export const ALLOWED_UPLOAD_MIME_TYPES = ["image/jpeg", "image/png"] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ianaTimezoneSchema = z.string().refine(
  (tz) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: "Must be a valid IANA time zone (e.g., America/Los_Angeles)." },
);
