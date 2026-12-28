import type { PatientOverviewData } from "./types";

/**
 * SYNTHETIC UI PREVIEW FIXTURE — NOT REAL PATIENT DATA.
 * Used strictly while Supabase (Phase 3) and the Python worker (Phases 4–6) are not yet connected.
 * Mirrors the fictional entities from the Stitch Patient Overview screen, with bug fixes:
 * - 3 reminders listed matches the dynamic summary count ("3 reminders today").
 * - Uses Carefolio domain fields (explicit verification state, source, author, demo flag).
 */
export const SYNTHETIC_OVERVIEW_FIXTURE: PatientOverviewData = {
  patientFirstName: "Alex",
  patientFullName: "Alex Rivera",
  patientInitials: "AR",
  timeZone: "America/Los_Angeles",
  asOfIso: "2026-12-27T16:00:00Z",
  dataSource: "synthetic_preview",
  reminders: [
    {
      id: "syn-rem-1",
      scheduledAtIso: "2026-12-27T16:00:00Z", // 08:00 AM PST
      medicationLabel: "Amoxicillin 500 mg",
      directionsSummary: "1 capsule · Take with water · Day 5 of 7",
      deliveryState: "delivered",
      verificationState: "clinician_verified",
      takenAtLabel: null,
    },
    {
      id: "syn-rem-2",
      scheduledAtIso: "2026-12-27T20:30:00Z", // 12:30 PM PST
      medicationLabel: "Vitamin D3 1000 IU",
      directionsSummary: "1 softgel · With lunch",
      deliveryState: "scheduled",
      verificationState: "clinician_verified",
      takenAtLabel: null,
    },
    {
      id: "syn-rem-3",
      scheduledAtIso: "2026-12-28T04:00:00Z", // 08:00 PM PST
      medicationLabel: "Metformin 500 mg",
      directionsSummary: "1 tablet · With evening meal",
      deliveryState: "scheduled",
      verificationState: "clinician_verified",
      takenAtLabel: null,
    },
  ],
  pendingReviews: [
    {
      id: "syn-rev-4092",
      referenceCode: "Rx #4092",
      medicationSummary: "Metformin 500 mg",
      scanTypeLabel: "Handwritten scan",
      flaggedField: "Frequency",
      rawOcrSnippet: "once daily? / evening",
      uploadedAtLabel: "18 Sep 2026",
    },
  ],
  nextAppointment: {
    id: "syn-appt-1",
    dateTimeLabel: "Thu, 10:30 AM",
    clinicianName: "Dr. Maya Patel",
    clinicName: "Linden Community Clinic",
    roomLabel: "Room 204",
  },
  interactionAlert: {
    status: "potential_interaction_found",
    title: "Potential interaction flagged",
    medicationsSummary: "Vascuprin 10 mg + Cardiolex 81 mg",
    description:
      "Appears in synthetic interaction reference data. Ask your pharmacist or doctor to review this combination. Never start, stop, or change a medication based on an alert alone.",
    datasetVersion: "Demo v2026.12",
    reviewedDateLabel: "27 Dec 2026",
    isDemo: true,
  },
  recentRecords: [
    {
      id: "syn-rec-1",
      kind: "prescription",
      title: "Prescription saved · Dr. Maya Patel",
      subtitle: "Amoxicillin 500 mg (7 days) · Source scan attached",
      dateLabel: "18 Sep 2026",
      authorLabel: "Dr. Maya Patel",
      sourceLabel: "Clinic scan",
      verificationState: "clinician_verified",
    },
    {
      id: "syn-rec-2",
      kind: "visit",
      title: "Outpatient checkup · Linden Community Clinic",
      subtitle: "Blood pressure review and medication reconciliation",
      dateLabel: "12 Aug 2026",
      authorLabel: "Dr. Maya Patel",
      sourceLabel: "Visit record",
      verificationState: "completed",
    },
  ],
};

export const EMPTY_OVERVIEW_DATA: PatientOverviewData = {
  patientFirstName: "Patient",
  patientFullName: "Carefolio Account",
  patientInitials: "CA",
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  asOfIso: new Date().toISOString(),
  dataSource: "synthetic_preview",
  reminders: [],
  pendingReviews: [],
  nextAppointment: null,
  interactionAlert: null,
  recentRecords: [],
};
