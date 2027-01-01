import "server-only";

import { getAppBaseUrl } from "@/lib/app-url";
import {
  evaluatePatientInteractions,
  formatInteractionSummary,
} from "@/lib/patient/interactions";
import { getDraftPrescriptionForUser } from "@/lib/patient/prescription-draft-service";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildPrescriptionDraftMessage } from "./copy";
import { getIdentityById, updateConversation } from "./identity";
import { sendWhatsAppReply } from "./outbound";

interface WhatsAppPrescriptionMeta {
  channel?: string;
  whatsapp_identity_id?: string;
  [key: string]: unknown;
}

async function loadWhatsAppPrescriptionContext(prescriptionId: string): Promise<{
  identityId: string;
  userId: string;
  metadata: WhatsAppPrescriptionMeta;
} | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data: rx } = await admin
    .from("prescriptions")
    .select("id, metadata")
    .eq("id", prescriptionId)
    .maybeSingle();
  if (!rx) return null;

  const metadata =
    rx.metadata && typeof rx.metadata === "object"
      ? (rx.metadata as WhatsAppPrescriptionMeta)
      : {};
  const identityId = metadata.whatsapp_identity_id;
  if (metadata.channel !== "whatsapp" || typeof identityId !== "string") {
    return null;
  }

  const identity = await getIdentityById(identityId);
  if (
    !identity ||
    identity.status !== "active" ||
    Boolean(identity.opted_out_at)
  ) {
    return null;
  }

  return { identityId: identity.id, userId: identity.user_id, metadata };
}

/**
 * OCR completion hook: when a WhatsApp-originated prescription finishes OCR,
 * enqueue the draft summary for the linked identity and switch the conversation
 * to prescription_draft state so CONFIRM/EDIT/CANCEL work on the next reply.
 *
 * Independent from OCR success: any failure here is caught by the caller so the
 * OCR pipeline never breaks because of WhatsApp.
 */
export async function notifyPrescriptionOcrCompleted(
  prescriptionId: string,
): Promise<void> {
  const ctx = await loadWhatsAppPrescriptionContext(prescriptionId);
  if (!ctx) return;

  const admin = createSupabaseAdminClient();
  if (!admin) return;

  const draft = await getDraftPrescriptionForUser(ctx.userId, prescriptionId);
  if (!draft.prescription || draft.medications.length === 0) return;

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", ctx.userId)
    .maybeSingle();

  let interactionNote: string | null = null;
  try {
    const interaction = await evaluatePatientInteractions({
      id: draft.prescription.patient_id,
      home_org_id: draft.prescription.org_id,
    });
    interactionNote = formatInteractionSummary(interaction) || null;
  } catch {
    interactionNote = null;
  }

  const message = buildPrescriptionDraftMessage({
    patientName:
      draft.prescription.patient_name_on_rx ||
      (profile?.full_name as string | null) ||
      "Patient",
    hospitalName: draft.prescription.hospital_name,
    doctorName: draft.prescription.doctor_name,
    medications: draft.medications.map((m) => ({
      medication_name: m.medication_name,
      strength_value: m.strength_value,
      strength_unit: m.strength_unit,
      dose_value: m.dose_value,
      dose_unit: m.dose_unit,
      frequency: m.frequency,
      duration_text: m.duration_text,
      is_prn: Boolean(m.is_prn),
      flagged_fields: m.flagged_fields ?? [],
      confidence_tier: m.confidence_tier,
      ocr_confidence: m.ocr_confidence,
    })),
    interactionNote,
    baseUrl: getAppBaseUrl(),
  });

  await sendWhatsAppReply({
    identityId: ctx.identityId,
    text: message,
    dedupeKey: `whatsapp-ocr-draft:${prescriptionId}`,
    relatedPrescriptionId: prescriptionId,
  });

  await updateConversation(ctx.identityId, {
    state: "prescription_draft",
    context: { prescriptionId },
  });
}

export async function notifyPrescriptionOcrFailed(
  prescriptionId: string,
  failureCode: string,
): Promise<void> {
  const ctx = await loadWhatsAppPrescriptionContext(prescriptionId);
  if (!ctx) return;

  const unreadable = failureCode === "OCR_UNREADABLE";
  const message = unreadable
    ? "I couldn't read that prescription photo. Please send a clearer, well-lit, straight-on photo of the full prescription, or type the medicine details manually."
    : `I couldn't finish reading that prescription photo because the reading service had a problem. The photo is saved — please try sending it again in a few minutes, or upload it on the website: ${getAppBaseUrl()}/patient/prescriptions`;

  await sendWhatsAppReply({
    identityId: ctx.identityId,
    text: message.trim(),
    dedupeKey: `whatsapp-ocr-fail:${prescriptionId}:${failureCode}`,
    relatedPrescriptionId: prescriptionId,
  });

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: conv } = await admin
      .from("whatsapp_conversations")
      .select("state, context")
      .eq("identity_id", ctx.identityId)
      .maybeSingle();
    const state = conv?.state as string | undefined;
    const context =
      conv?.context && typeof conv.context === "object"
        ? (conv.context as Record<string, unknown>)
        : {};
    if (
      (state === "awaiting_prescription_ocr" ||
        state === "prescription_draft") &&
      (context.prescriptionId === undefined ||
        context.prescriptionId === prescriptionId)
    ) {
      await updateConversation(ctx.identityId, { state: "idle", context: {} });
    }
  }
}
