import type {
  InteractionCheckStatus,
  MedicationSource,
  PrescriptionStatus,
  VerificationState,
} from "@/lib/schemas/domain";

export type PortalPreviewMode = "synthetic" | "empty" | "loading" | "error";

export type ConfidenceTier =
  | "auto_verified"
  | "needs_review"
  | "manual_check_required";

export interface PrescriptionListItem {
  id: string;
  referenceCode: string;
  patientName: string;
  medicationSummary: string;
  scanType: "Printed" | "Handwritten";
  status: PrescriptionStatus;
  flaggedCount: number;
  uploadedAtLabel: string;
  sourceType: MedicationSource;
  verificationState: VerificationState;
  hospitalName?: string | null;
  doctorName?: string | null;
  prescriptionDate?: string | null;
  verifiedMedicineNames?: string[];
  overallConfidence?: number | null;
  confidenceTier?: ConfidenceTier | null;
  errorMessage?: string;
  orgName: string;
}

export interface OcrBox {
  id: string;
  fieldKey: string;
  label: string;
  text: string;
  confidence: number;
  /** Percentage coordinates (0–100) relative to synthetic scan frame */
  x: number;
  y: number;
  w: number;
  h: number;
  flagged: boolean;
}

export interface ReviewMedicationField {
  id: string;
  medicationName: string;
  fuzzySuggestions: string[];
  strengthValue: string;
  strengthUnit: string;
  doseValue: string;
  doseUnit: string;
  route: string;
  frequency: string;
  durationText: string;
  originalDirections: string;
  isPrn: boolean;
  flaggedFields: string[];
  rawOcrText: string;
  provenanceNote: string;
  boxId: string;
  ocrConfidence?: number | null;
  confidenceTier?: ConfidenceTier | null;
  sourceType: MedicationSource;
  verificationState: VerificationState;
  activeForReminders: boolean;
}

export interface PrescriptionHeaderMetadata {
  hospitalName?: string | null;
  doctorName?: string | null;
  patientNameOnRx?: string | null;
  patientIdOnRx?: string | null;
  prescriptionDate?: string | null;
  prerequisites?: string[];
}

export interface PrescriptionReviewRecord {
  id: string;
  referenceCode: string;
  patientId: string;
  patientName: string;
  clinicLabel: string;
  prescriberLabel: string;
  scanType: "Printed" | "Handwritten";
  status: PrescriptionStatus;
  uploadedAtLabel: string;
  header?: PrescriptionHeaderMetadata;
  verifiedMedicineNames?: string[];
  overallConfidence?: number | null;
  confidenceTier?: ConfidenceTier | null;
  rawOcrFullText: string;
  boxes: OcrBox[];
  medications: ReviewMedicationField[];
}

export interface TimelineEvent {
  id: string;
  category: "prescription" | "medication" | "reminder" | "visit";
  title: string;
  summary: string;
  dateLabel: string;
  timeLabel?: string;
  sourceLabel: string;
  authorLabel: string;
  verificationState: "clinician_verified" | "patient_reported" | "completed" | "scheduled";
}

export interface ReminderDeliveryRow {
  id: string;
  medicationLabel: string;
  scheduledAtLabel: string;
  channel: "In-app" | "Web Push (generic)";
  status: "delivered" | "scheduled" | "superseded" | "failed";
  detail: string;
  timeZone: string;
}

export interface AppointmentRow {
  id: string;
  patientId: string;
  patientName: string;
  clinicianName: string;
  clinicName: string;
  roomLabel: string;
  dateLabel: string;
  dayKey: "Mon" | "Tue" | "Wed" | "Thu" | "Fri";
  timeSlot: "09:00" | "10:30" | "14:00";
  timeRangeLabel: string;
  status: "confirmed" | "booked" | "cancelled";
  /** Hidden strictly from scheduler role in UI & Phase 3 RLS */
  clinicalSummary?: string;
  lastVerifiedLabel?: string;
}

export interface InteractionRuleEvaluation {
  id: string;
  status: InteractionCheckStatus;
  title: string;
  ingredientsChecked: string[];
  unmappedIngredients: string[];
  coverageComplete: boolean;
  severity?: "moderate" | "major" | "informational";
  summary: string;
  datasetVersion: string;
  reviewedDateLabel: string;
  isDemo: boolean;
}

export interface AuditLogRow {
  id: string;
  timestampLabel: string;
  actorLabel: string;
  role: string;
  action: string;
  target: string;
  outcome: "allowed" | "denied";
  orgName: string;
}

export interface OrgMemberRow {
  id: string;
  name: string;
  email: string;
  role: "clinician" | "scheduler" | "org_admin";
  scopeSummary: string;
  status: "active" | "invited";
}
