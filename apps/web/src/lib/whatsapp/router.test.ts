// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WhatsAppIdentity } from "./identity";

const mocks = vi.hoisted(() => ({
  loadPatientContext: vi.fn(),
  getTodayDoses: vi.fn(),
  markDoseTaken: vi.fn(),
  snoozeDose: vi.fn(),
  skipDose: vi.fn(),
  getMedicationList: vi.fn(),
  getReminderSchedule: vi.fn(),
  getUpcomingAppointments: vi.fn(),
  listPassportShares: vi.fn(),
  getTimelineSummary: vi.fn(),
  getHealthMetricsSummary: vi.fn(),
  listLabReports: vi.fn(),
  evaluatePatientInteractions: vi.fn(),
  formatInteractionSummary: vi.fn(),
  getDraftPrescriptionForUser: vi.fn(),
  editDraftMedication: vi.fn(),
  ensureConversation: vi.fn(),
  updateConversation: vi.fn(),
  consumeLinkCode: vi.fn(),
  setOptOut: vi.fn(),
  setOptIn: vi.fn(),
  executeConfirmedAction: vi.fn(),
  executeWhatsAppTool: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/patient/assistant-tools", () => ({
  loadPatientContext: mocks.loadPatientContext,
  getTodayDoses: mocks.getTodayDoses,
  markDoseTaken: mocks.markDoseTaken,
  snoozeDose: mocks.snoozeDose,
  skipDose: mocks.skipDose,
  getMedicationList: mocks.getMedicationList,
  getReminderSchedule: mocks.getReminderSchedule,
  getUpcomingAppointments: mocks.getUpcomingAppointments,
  listPassportShares: mocks.listPassportShares,
  getTimelineSummary: mocks.getTimelineSummary,
  getHealthMetricsSummary: mocks.getHealthMetricsSummary,
  listLabReports: mocks.listLabReports,
}));
vi.mock("@/lib/patient/interactions", () => ({
  evaluatePatientInteractions: mocks.evaluatePatientInteractions,
  formatInteractionSummary: mocks.formatInteractionSummary,
}));
vi.mock("@/lib/patient/prescription-draft-service", () => ({
  getDraftPrescriptionForUser: mocks.getDraftPrescriptionForUser,
  editDraftMedication: mocks.editDraftMedication,
}));
vi.mock("./identity", () => ({
  ensureConversation: mocks.ensureConversation,
  updateConversation: mocks.updateConversation,
  consumeLinkCode: mocks.consumeLinkCode,
  setOptOut: mocks.setOptOut,
  setOptIn: mocks.setOptIn,
}));
vi.mock("./tools", () => ({
  executeConfirmedAction: mocks.executeConfirmedAction,
  executeWhatsAppTool: mocks.executeWhatsAppTool,
}));
vi.mock("./agent", () => ({
  runWhatsAppAgent: vi.fn(),
  loadWhatsAppHistory: vi.fn(),
}));

import { WHATSAPP_HELP_TEXT } from "./copy";
import { routeInboundMessage } from "./router";

const NOW = new Date("2027-01-02T10:00:00.000Z");

const identity: WhatsAppIdentity = {
  id: "identity-1",
  user_id: "user-1",
  phone_e164: "+919999999999",
  wa_id: "919999999999",
  status: "active",
  opted_in_at: "2027-01-01T00:00:00.000Z",
  opted_out_at: null,
  created_at: "2027-01-01T00:00:00.000Z",
  updated_at: "2027-01-01T00:00:00.000Z",
};

const ctx = {
  userId: "user-1",
  patientId: "patient-1",
  homeOrgId: "org-1",
  patientName: "Rahul Sharma",
  firstName: "Rahul",
  timezone: "Asia/Kolkata",
  reminderPreferences: {
    morning: "08:00",
    afternoon: "14:00",
    evening: "21:00",
    bedtime: "22:00",
  },
};

const dose = {
  instanceId: "inst-1",
  scheduleId: "sched-1",
  medicationId: "med-1",
  orgId: "org-1",
  medicationName: "Metformin",
  strength: "500 mg",
  dose: "1 tablet",
  frequency: "twice daily",
  dueAt: "2027-01-02T02:30:00.000Z",
  localTime: "08:00",
  localTimeLabel: "8:00 AM",
  takenAt: null,
  skippedAt: null,
  statusRaw: "pending",
};

function conversation(state = "idle", contextData: Record<string, unknown> = {}) {
  return {
    id: "conversation-1",
    identity_id: identity.id,
    state,
    context: contextData,
    last_inbound_at: null,
    created_at: "2027-01-01T00:00:00.000Z",
    updated_at: "2027-01-01T00:00:00.000Z",
  };
}

function input(overrides: Partial<Parameters<typeof routeInboundMessage>[0]> = {}) {
  return {
    waId: identity.wa_id,
    text: "HELP",
    messageType: "text",
    waMessageId: "wamid.in.1",
    identity,
    now: NOW,
    ...overrides,
  };
}

describe("routeInboundMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadPatientContext.mockResolvedValue(ctx);
    mocks.ensureConversation.mockResolvedValue(conversation());
    mocks.updateConversation.mockImplementation(async () => conversation());
    mocks.getTodayDoses.mockResolvedValue([dose]);
    mocks.getMedicationList.mockResolvedValue([]);
    mocks.getReminderSchedule.mockResolvedValue({
      timezone: "Asia/Kolkata",
      reminderPreferences: ctx.reminderPreferences,
      schedules: [],
    });
    mocks.getUpcomingAppointments.mockResolvedValue([]);
    mocks.listPassportShares.mockResolvedValue([]);
    mocks.getTimelineSummary.mockResolvedValue([]);
    mocks.listLabReports.mockResolvedValue([]);
    mocks.getHealthMetricsSummary.mockResolvedValue({
      timezone: "Asia/Kolkata",
      today: null,
      latest: null,
    });
    mocks.evaluatePatientInteractions.mockResolvedValue({
      enabled: false,
      status: "unable_to_check",
    });
    mocks.formatInteractionSummary.mockReturnValue("");
    mocks.getDraftPrescriptionForUser.mockResolvedValue({
      prescription: {
        id: "rx-1",
        patient_id: "patient-1",
        org_id: "org-1",
        status: "needs_review",
        hospital_name: "City Hospital",
        doctor_name: "Dr Rao",
        patient_name_on_rx: "Rahul Sharma",
        prescription_date: "2027-01-02",
        prerequisites: [],
        confidence_tier: "high",
        metadata: {},
      },
      medications: [],
    });
    mocks.markDoseTaken.mockResolvedValue({
      ok: true,
      message: "Marked Metformin 500 mg as taken.",
      dose,
    });
    mocks.snoozeDose.mockResolvedValue({
      ok: true,
      message: "Snoozed.",
      dose,
      minutes: 10,
      untilIso: "2027-01-02T10:10:00.000Z",
      untilLocalTime: "3:40 PM",
    });
    mocks.skipDose.mockResolvedValue({
      ok: true,
      message: "Marked Metformin 500 mg as skipped.",
      dose,
    });
    mocks.executeConfirmedAction.mockResolvedValue({
      ok: true,
      message: "Done.",
    });
  });

  it("sends only linking instructions to unlinked numbers", async () => {
    const result = await routeInboundMessage(
      input({ identity: null, text: "what medicines do I take?" }),
    );
    expect(result.identityId).toBeNull();
    expect(result.replies[0]).toContain("not linked");
    expect(mocks.loadPatientContext).not.toHaveBeenCalled();
    expect(mocks.updateConversation).not.toHaveBeenCalled();
  });

  it("handles STOP by opting out and resetting conversation state", async () => {
    const result = await routeInboundMessage(input({ text: "stop" }));
    expect(mocks.setOptOut).toHaveBeenCalledWith(identity);
    expect(result.replies[0]).toContain("unsubscribed");
    expect(mocks.updateConversation).toHaveBeenCalledWith(
      identity.id,
      expect.objectContaining({ state: "idle", context: {} }),
    );
  });

  it("handles START <code> with invalid codes", async () => {
    mocks.consumeLinkCode.mockResolvedValue({ ok: false, reason: "expired" });
    const result = await routeInboundMessage(input({ text: "START 123456" }));
    expect(mocks.consumeLinkCode).toHaveBeenCalledWith(
      expect.objectContaining({ code: "123456", waId: identity.wa_id }),
    );
    expect(result.replies[0]).toContain("invalid or expired");
  });

  it("links a valid START <code> and sends a welcome message", async () => {
    mocks.consumeLinkCode.mockResolvedValue({
      ok: true,
      identity,
      userId: "user-1",
      fullName: "Rahul Sharma",
    });
    const result = await routeInboundMessage(
      input({ text: "START 123456", identity: null }),
    );
    expect(result.identityId).toBe(identity.id);
    expect(result.replies[0]).toContain("WhatsApp connected to your Carefolio account (Rahul)");
    expect(mocks.ensureConversation).toHaveBeenCalledWith(identity.id);
    expect(mocks.updateConversation).toHaveBeenCalledWith(
      identity.id,
      expect.objectContaining({ state: "idle", context: {} }),
    );
  });

  it("re-enables messages with START when linked and opted out", async () => {
    const optedOut = {
      ...identity,
      opted_out_at: "2027-01-01T12:00:00.000Z",
    };
    const result = await routeInboundMessage(
      input({ identity: optedOut, text: "START" }),
    );
    expect(mocks.setOptIn).toHaveBeenCalledWith(optedOut);
    expect(result.replies[0]).toContain("back on");
  });

  it("blocks normal commands while opted out", async () => {
    const optedOut = {
      ...identity,
      opted_out_at: "2027-01-01T12:00:00.000Z",
    };
    const result = await routeInboundMessage(
      input({ identity: optedOut, text: "TODAY" }),
    );
    expect(result.replies[0]).toContain("unsubscribed");
    expect(mocks.getTodayDoses).not.toHaveBeenCalled();
  });

  it("returns the help text", async () => {
    const result = await routeInboundMessage(input({ text: "HELP" }));
    expect(result.replies[0]).toBe(WHATSAPP_HELP_TEXT);
  });

  it("formats today's doses in the patient timezone", async () => {
    const result = await routeInboundMessage(input({ text: "TODAY" }));
    expect(mocks.getTodayDoses).toHaveBeenCalledWith(ctx);
    expect(result.replies[0]).toContain("Metformin 500 mg");
    expect(result.replies[0]).toContain("08:00");
    expect(result.replies[0]).toContain("Pending");
  });

  it("marks a dose taken with the WhatsApp channel", async () => {
    const result = await routeInboundMessage(input({ text: "TAKEN" }));
    expect(mocks.markDoseTaken).toHaveBeenCalledWith(
      ctx,
      { query: undefined },
      { channel: "whatsapp", identityId: identity.id },
    );
    expect(result.replies[0]).toContain("Marked Metformin 500 mg as taken.");
  });

  it("asks which dose when TAKEN is ambiguous", async () => {
    mocks.markDoseTaken.mockResolvedValue({
      ok: false,
      reason: "ambiguous",
      message: "More than one dose matches.",
      candidates: [dose, { ...dose, instanceId: "inst-2", localTime: "21:00" }],
    });
    const result = await routeInboundMessage(
      input({ text: "TAKEN Metformin" }),
    );
    expect(result.replies[0]).toContain("More than one dose matches");
    expect(result.replies[0]).toContain("inst-2".length > 0 ? "21:00" : "");
  });

  it("snoozes a dose with minutes", async () => {
    const result = await routeInboundMessage(input({ text: "SNOOZE 10" }));
    expect(mocks.snoozeDose).toHaveBeenCalledWith(
      ctx,
      { minutes: 10 },
      { channel: "whatsapp", identityId: identity.id },
    );
    expect(result.replies[0]).toContain("for 10 minutes");
    expect(result.replies[0]).toContain("3:40 PM");
  });

  it("skips a dose", async () => {
    const result = await routeInboundMessage(input({ text: "SKIP 08:00" }));
    expect(mocks.skipDose).toHaveBeenCalledWith(
      ctx,
      { query: "08:00" },
      { channel: "whatsapp", identityId: identity.id },
    );
    expect(result.replies[0]).toContain("skipped");
  });

  it("stores a pending confirmation for SET EVENING", async () => {
    const result = await routeInboundMessage(
      input({ text: "SET EVENING 21:30" }),
    );
    expect(result.replies[0]).toContain("Update evening reminder time");
    expect(mocks.updateConversation).toHaveBeenCalledWith(
      identity.id,
      expect.objectContaining({
        state: "confirming_action",
        context: expect.objectContaining({
          pendingAction: {
            type: "update_reminder_times",
            patch: { evening: "21:30" },
          },
        }),
      }),
    );
    expect(mocks.executeConfirmedAction).not.toHaveBeenCalled();
  });

  it("executes a pending action on YES and clears state", async () => {
    const pendingAction = {
      type: "update_reminder_times",
      patch: { evening: "21:30" },
    };
    mocks.ensureConversation.mockResolvedValue(
      conversation("confirming_action", { pendingAction }),
    );
    const result = await routeInboundMessage(input({ text: "YES" }));
    expect(mocks.executeConfirmedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        patientId: "patient-1",
        identityId: identity.id,
      }),
      pendingAction,
    );
    expect(result.replies[0]).toBe("Done.");
    expect(mocks.updateConversation).toHaveBeenLastCalledWith(
      identity.id,
      expect.objectContaining({ state: "idle", context: {} }),
    );
  });

  it("cancels a pending action on CANCEL", async () => {
    mocks.ensureConversation.mockResolvedValue(
      conversation("confirming_action", {
        pendingAction: { type: "delete_medication", medicationId: "m1", name: "X" },
      }),
    );
    const result = await routeInboundMessage(input({ text: "CANCEL" }));
    expect(result.replies[0]).toBe("Cancelled.");
    expect(mocks.executeConfirmedAction).not.toHaveBeenCalled();
    expect(mocks.updateConversation).toHaveBeenLastCalledWith(
      identity.id,
      expect.objectContaining({ state: "idle", context: {} }),
    );
  });

  it("confirms a prescription draft on CONFIRM", async () => {
    mocks.ensureConversation.mockResolvedValue(
      conversation("prescription_draft", { prescriptionId: "rx-1" }),
    );
    mocks.executeConfirmedAction.mockResolvedValue({
      ok: true,
      message: "Added 2 medicine(s).",
    });
    const result = await routeInboundMessage(input({ text: "CONFIRM" }));
    expect(mocks.executeConfirmedAction).toHaveBeenCalledWith(
      expect.objectContaining({ identityId: identity.id }),
      { type: "confirm_prescription", prescriptionId: "rx-1" },
    );
    expect(result.replies[0]).toContain("Added 2 medicine(s).");
    expect(mocks.updateConversation).toHaveBeenLastCalledWith(
      identity.id,
      expect.objectContaining({ state: "idle" }),
    );
  });

  it("cancels a prescription draft on CANCEL", async () => {
    mocks.ensureConversation.mockResolvedValue(
      conversation("prescription_draft", { prescriptionId: "rx-1" }),
    );
    const result = await routeInboundMessage(input({ text: "CANCEL" }));
    expect(result.replies[0]).toContain("Cancelled the prescription review");
    expect(mocks.executeConfirmedAction).not.toHaveBeenCalled();
    expect(mocks.updateConversation).toHaveBeenLastCalledWith(
      identity.id,
      expect.objectContaining({ state: "idle" }),
    );
  });

  it("edits a draft medication and resends the summary", async () => {
    mocks.ensureConversation.mockResolvedValue(
      conversation("prescription_draft", { prescriptionId: "rx-1" }),
    );
    mocks.editDraftMedication.mockResolvedValue({
      ok: true,
      status: 200,
      prescription: {},
      medications: [],
    });
    const result = await routeInboundMessage(
      input({ text: "EDIT 1 frequency twice daily" }),
    );
    expect(mocks.editDraftMedication).toHaveBeenCalledWith({
      userId: "user-1",
      prescriptionId: "rx-1",
      index: 1,
      field: "frequency",
      value: "twice daily",
    });
    expect(result.replies[0]).toContain("Updated.");
    expect(result.replies[0]).toContain("I found 0 medicines");
  });

  it("creates a pending share action from a natural language share request", async () => {
    const result = await routeInboundMessage(
      input({ text: "share my passport with Dr Mehta for 24 hours" }),
    );
    expect(result.replies[0]).toContain('Create a Health Passport link for "Dr Mehta"');
    expect(mocks.updateConversation).toHaveBeenCalledWith(
      identity.id,
      expect.objectContaining({
        state: "confirming_action",
        context: expect.objectContaining({
          pendingAction: {
            type: "create_share",
            input: { recipientLabel: "Dr Mehta", expiresInHours: 24 },
            label: "Dr Mehta",
            hours: 24,
          },
        }),
      }),
    );
  });

  it("prepares a delete confirmation for DELETE <medicine>", async () => {
    mocks.getMedicationList.mockResolvedValue([
      {
        id: "med-1",
        medicationName: "Metformin",
        strength: "500 mg",
        dose: "1 tablet",
        frequency: "twice daily",
        durationText: "30 days",
        isPrn: false,
      },
    ]);
    const result = await routeInboundMessage(input({ text: "DELETE Metformin" }));
    expect(result.replies[0]).toContain("Remove Metformin");
    expect(mocks.updateConversation).toHaveBeenCalledWith(
      identity.id,
      expect.objectContaining({
        state: "confirming_action",
        context: expect.objectContaining({
          pendingAction: {
            type: "delete_medication",
            medicationId: "med-1",
            name: "Metformin",
          },
        }),
      }),
    );
  });

  it("lists lab reports", async () => {
    mocks.listLabReports.mockResolvedValue([
      {
        id: "lab-1",
        title: "Complete Blood Count",
        labName: "City Labs",
        doctorName: null,
        reportDate: "2027-01-01",
        status: "needs_review",
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    ]);
    const result = await routeInboundMessage(input({ text: "LABS" }));
    expect(result.replies[0]).toContain("Complete Blood Count");
  });
});
