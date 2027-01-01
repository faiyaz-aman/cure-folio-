import "server-only";

import { randomUUID } from "node:crypto";
import { getAppBaseUrl } from "@/lib/app-url";
import { ImageValidationError, validateAndStripPrescriptionImage } from "@/lib/image/sanitize";
import { enqueuePrescriptionOcr, processPrescriptionJobById } from "@/lib/ocr/queue";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET_SCANS } from "@/lib/supabase/env";
import { logWhatsAppAudit } from "./audit";
import { downloadMedia, WhatsAppApiError } from "./client";
import { updateConversation, type WhatsAppIdentity } from "./identity";
import { sendWhatsAppReply } from "./outbound";

export interface InboundImageParams {
  identity: WhatsAppIdentity;
  mediaId: string;
  caption?: string;
  waMessageId: string;
}

async function reply(
  identityId: string,
  waMessageId: string,
  text: string,
  dedupeSuffix = "reply",
): Promise<void> {
  await sendWhatsAppReply({
    identityId,
    text,
    dedupeKey: `media:${waMessageId}:${dedupeSuffix}`,
  });
}

function mapImageError(err: unknown): string {
  if (err instanceof ImageValidationError) {
    if (err.code === "TOO_LARGE") {
      return "That image is too large. Please send a JPEG or PNG photo under 10 MB.";
    }
    if (err.code === "INVALID_MIME") {
      return "Unsupported file. Please send the prescription as a JPEG or PNG photo.";
    }
    return "I couldn't read that image. Please send a clearer, straight-on photo of the full prescription.";
  }
  if (err instanceof WhatsAppApiError) {
    if (err.code === "MEDIA_TOO_LARGE") {
      return "That image is too large. Please send a JPEG or PNG photo under 10 MB.";
    }
    if (err.code === "WHATSAPP_NOT_CONFIGURED") {
      return "WhatsApp media handling is not configured on the server yet.";
    }
    return "I couldn't download that image. Please try sending it again.";
  }
  return "Something went wrong while reading that prescription photo. Please try again.";
}

export async function processInboundImage(
  params: InboundImageParams,
): Promise<{ handled: boolean; prescriptionId?: string }> {
  const { identity, mediaId, waMessageId } = params;
  const admin = createSupabaseAdminClient();
  if (!admin) return { handled: false };

  const limit = checkRateLimit(`wa:img:${identity.wa_id}`, {
    limit: 5,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    await reply(
      identity.id,
      waMessageId,
      `Too many prescription photo uploads. Please try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).`,
      "rate-limit",
    );
    return { handled: true };
  }

  // Mark conversation as waiting for OCR early so stray text replies are
  // answered while media downloads.
  const nowIso = new Date().toISOString();
  await updateConversation(identity.id, {
    state: "awaiting_prescription_ocr",
    context: { waMessageId },
    lastInboundAt: nowIso,
  });

  try {
    const downloaded = await downloadMedia(mediaId);
    const sanitized = await validateAndStripPrescriptionImage(downloaded.buffer);

    const { data: patient } = await admin
      .from("patient_profiles")
      .select("id, home_org_id")
      .eq("user_id", identity.user_id)
      .maybeSingle();
    if (!patient?.id || !patient.home_org_id) {
      await reply(
        identity.id,
        waMessageId,
        `Your Carefolio account needs an assigned clinic organization before prescriptions can be uploaded. Please check your account or upload on the web: ${getAppBaseUrl()}/patient/prescriptions`,
        "no-org",
      );
      await updateConversation(identity.id, { state: "idle", context: {} });
      return { handled: true };
    }

    const prescriptionId = randomUUID();
    const storagePath = `${patient.home_org_id}/${patient.id}/${prescriptionId}.${sanitized.extension}`;

    const { error: uploadErr } = await admin.storage
      .from(STORAGE_BUCKET_SCANS)
      .upload(storagePath, sanitized.buffer, {
        contentType: sanitized.mimeType,
        upsert: false,
      });
    if (uploadErr) {
      await reply(
        identity.id,
        waMessageId,
        "I couldn't store that prescription photo. Please try sending it again.",
        "upload-failed",
      );
      await updateConversation(identity.id, { state: "idle", context: {} });
      return { handled: true };
    }

    const { error: rxErr } = await admin.from("prescriptions").insert({
      id: prescriptionId,
      patient_id: patient.id,
      org_id: patient.home_org_id,
      uploaded_by: identity.user_id,
      storage_path: storagePath,
      mime_type: sanitized.mimeType,
      byte_size: sanitized.byteSize,
      width_px: sanitized.widthPx,
      height_px: sanitized.heightPx,
      sha256_hex: sanitized.sha256Hex,
      exif_stripped: true,
      status: "queued",
      source_type: "ocr_draft",
      verification_state: "unverified",
      metadata: {
        channel: "whatsapp",
        whatsapp_identity_id: identity.id,
        whatsapp_message_id: waMessageId,
      },
    });
    if (rxErr) {
      await admin.storage.from(STORAGE_BUCKET_SCANS).remove([storagePath]);
      await reply(
        identity.id,
        waMessageId,
        "I couldn't create the prescription record. Please try again later.",
        "record-failed",
      );
      await updateConversation(identity.id, { state: "idle", context: {} });
      return { handled: true };
    }

    const jobId = await enqueuePrescriptionOcr({
      prescription_id: prescriptionId,
      patient_id: patient.id,
      org_id: patient.home_org_id,
      storage_path: storagePath,
      mime_type: sanitized.mimeType,
      uploaded_by: identity.user_id,
    });
    if (!jobId) {
      await admin
        .from("prescriptions")
        .update({
          status: "failed",
          failure_code: "OCR_QUEUE_FAILED",
          failure_detail: {
            code: "OCR_QUEUE_FAILED",
            message: "Could not enqueue OCR job.",
          },
        })
        .eq("id", prescriptionId);
      await reply(
        identity.id,
        waMessageId,
        `I couldn't start reading the prescription. Please try uploading again from the website: ${getAppBaseUrl()}/patient/prescriptions`,
        "queue-failed",
      );
      await updateConversation(identity.id, { state: "idle", context: {} });
      return { handled: true };
    }

    await logWhatsAppAudit(admin, {
      userId: identity.user_id,
      orgId: patient.home_org_id,
      action: "PRESCRIPTION_UPLOADED",
      targetType: "prescription",
      targetId: prescriptionId,
      metadata: {
        channel: "whatsapp",
        mime_type: sanitized.mimeType,
        byte_size: sanitized.byteSize,
        queued_job_id: jobId,
      },
    });

    await updateConversation(identity.id, {
      state: "awaiting_prescription_ocr",
      context: { prescriptionId, waMessageId },
      lastInboundAt: nowIso,
    });

    await reply(
      identity.id,
      waMessageId,
      "Prescription received. Reading it now — I'll message you in a moment.",
      "ack",
    );

    // Process the OCR job inside the webhook's after() callback. If it does not
    // finish (timeout/crash), /api/cron/ocr recovers the queued job and the OCR
    // completion hook still sends the WhatsApp draft summary.
    try {
      await processPrescriptionJobById(jobId);
    } catch {
      // Recovery handled by existing OCR cron.
    }

    return { handled: true, prescriptionId };
  } catch (err) {
    console.error("[whatsapp] media processing failed", {
      code: err instanceof ImageValidationError || err instanceof WhatsAppApiError
        ? err.code
        : "UNKNOWN",
    });
    await reply(identity.id, waMessageId, mapImageError(err), "error");
    await updateConversation(identity.id, { state: "idle", context: {} });
    return { handled: true };
  }
}
