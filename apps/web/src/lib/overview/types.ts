import type { InteractionCheckStatus, VerificationState } from "@/lib/schemas/domain";

export type OverviewPreviewMode = "synthetic" | "empty" | "loading" | "error";

export type ReminderDeliveryState =
  | "scheduled"
  | "delivered"
  | "failed"
  | "superseded";

export interface OverviewReminder {
  id: string;
  scheduledAtIso: string;
  medicationLabel: string;
  directionsSummary: string;
  deliveryState: ReminderDeliveryState;
  verificationState: VerificationState;
  takenAtLabel: string | null;
}

export interface OverviewPendingReview {
  id: string;
  referenceCode: string;
  medicationSummary: string;
  scanTypeLabel: string;
  flaggedField: string;
  rawOcrSnippet: string;
  uploadedAtLabel: string;
}

export interface OverviewAppointment {
  id: string;
  dateTimeLabel: string;
  clinicianName: string;
  clinicName: string;
  roomLabel?: string;
}

export interface OverviewInteractionAlert {
  status: InteractionCheckStatus;
  title: string;
  medicationsSummary: string;
  description: string;
  datasetVersion: string;
  reviewedDateLabel: string;
  isDemo: boolean;
}

export interface OverviewRecentRecord {
  id: string;
  kind: "prescription" | "visit";
  title: string;
  subtitle: string;
  dateLabel: string;
  authorLabel: string;
  sourceLabel: string;
  verificationState: "clinician_verified" | "patient_reported" | "completed";
}

export interface PatientOverviewData {
  patientId?: string;
  patientFirstName: string;
  patientFullName: string;
  patientInitials: string;
  timeZone: string;
  asOfIso: string;
  reminders: OverviewReminder[];
  pendingReviews: OverviewPendingReview[];
  nextAppointment: OverviewAppointment | null;
  interactionAlert: OverviewInteractionAlert | null;
  recentRecords: OverviewRecentRecord[];
  dataSource: "supabase" | "synthetic_preview";
}
