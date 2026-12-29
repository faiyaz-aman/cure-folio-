import { describe, expect, it } from "vitest";
import {
  ianaTimezoneSchema,
  medicationDraftSchema,
} from "./domain";

describe("medicationDraftSchema clinical safety invariants", () => {
  it("allows an unverified draft with separate strength and dose fields", () => {
    const parsed = medicationDraftSchema.safeParse({
      medicationName: "Amoxicillin",
      strengthValue: "500",
      strengthUnit: "mg",
      doseValue: "1",
      doseUnit: "capsule",
      route: "oral",
      frequency: "twice daily",
      durationText: "7 days",
      originalDirections: "Take 1 capsule by mouth twice daily for 7 days",
      isPrn: false,
      sourceType: "ocr_draft",
      verificationState: "unverified",
      activeForReminders: false,
    });

    expect(parsed.success).toBe(true);
  });

  it("allows activating reminders for a patient-verified non-PRN medication", () => {
    const parsed = medicationDraftSchema.safeParse({
      medicationName: "Metformin",
      strengthValue: "500",
      strengthUnit: "mg",
      doseValue: "1",
      doseUnit: "tablet",
      route: "oral",
      frequency: "once daily",
      durationText: "30 days",
      originalDirections: "Take 1 tablet daily",
      isPrn: false,
      sourceType: "patient_reported",
      verificationState: "unverified",
      activeForReminders: true,
    });

    expect(parsed.success).toBe(true);
  });

  it("blocks converting as-needed (PRN) instructions into active fixed-time reminders", () => {
    const parsed = medicationDraftSchema.safeParse({
      medicationName: "Acetaminophen",
      strengthValue: "500",
      strengthUnit: "mg",
      doseValue: "1",
      doseUnit: "tablet",
      route: "oral",
      frequency: "as needed",
      durationText: null,
      originalDirections: "Take 1 tablet as needed for pain",
      isPrn: true,
      sourceType: "clinician_verified",
      verificationState: "clinician_verified",
      activeForReminders: true,
    });

    expect(parsed.success).toBe(false);
  });
});

describe("ianaTimezoneSchema", () => {
  it("accepts valid IANA time zones and rejects invalid ones", () => {
    expect(ianaTimezoneSchema.safeParse("America/Los_Angeles").success).toBe(true);
    expect(ianaTimezoneSchema.safeParse("Asia/Kolkata").success).toBe(true);
    expect(ianaTimezoneSchema.safeParse("Not/A_Zone").success).toBe(false);
  });
});
