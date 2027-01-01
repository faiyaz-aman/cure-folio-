import "server-only";

import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient, type SupabaseAdminClient } from "@/lib/supabase/admin";
import { markRead, sendText } from "./client";
import { getActiveIdentityForPhone } from "./identity";
import { processInboundImage } from "./media";
import type { ParsedWhatsAppMessage, ParsedWhatsAppStatus } from "./parser";
import { routeInboundMessage } from "./router";
import { sendWhatsAppReply } from "./outbound";

const INBOUND_RATE_LIMIT = 30;
const INBOUND_RATE_WINDOW_MS = 60_000;

async function sendUnlinkedReply(
  admin: SupabaseAdminClient | null,
  to: string,
  text: string,
): Promise<void> {
  try {
    const result = await sendText(to, text);
    if (admin) {
      const waMessageId = result.messageId || `local-outbound:unlinked:${Date.now()}`;
      await admin.from("whatsapp_messages").insert({
        identity_id: null,
        wa_message_id: waMessageId,
        direction: "outbound",
        message_type: "text",
        body: text,
        status: "sent",
        metadata: { unlinked_recipient: true },
      });
    }
  } catch (err) {
    console.error("[whatsapp] unlinked reply failed", {
      code: err instanceof Error ? err.name : "UNKNOWN",
    });
  }
}

export async function processWhatsAppStatus(
  status: ParsedWhatsAppStatus,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;

  const patch: Record<string, unknown> = { status: status.status };
  if (status.errors) {
    patch.metadata = { errors: status.errors };
  }
  await admin
    .from("whatsapp_messages")
    .update(patch)
    .eq("wa_message_id", status.waMessageId)
    .eq("direction", "outbound");
}

export async function processWhatsAppInboundMessage(
  message: ParsedWhatsAppMessage,
): Promise<{ duplicate: boolean; handled: boolean }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { duplicate: false, handled: false };

  const identity = await getActiveIdentityForPhone(message.from);

  // Insert first: the unique wa_message_id constraint is the idempotency gate
  // for Meta webhook retries.
  const { data: inserted, error: insertErr } = await admin
    .from("whatsapp_messages")
    .insert({
      identity_id: identity?.id ?? null,
      wa_message_id: message.waMessageId,
      direction: "inbound",
      message_type: message.messageType,
      body: message.text || null,
      media_id: message.mediaId,
      status: "received",
      metadata: message.contactName
        ? { contact_name: message.contactName }
        : {},
    })
    .select("id")
    .single();

  if (insertErr) {
    if (insertErr.code === "23505") {
      return { duplicate: true, handled: false };
    }
    console.error("[whatsapp] failed to log inbound message", {
      code: insertErr.code,
    });
    return { duplicate: false, handled: false };
  }
  void inserted;

  const limit = checkRateLimit(`wa:in:${message.from}`, {
    limit: INBOUND_RATE_LIMIT,
    windowMs: INBOUND_RATE_WINDOW_MS,
  });
  if (!limit.allowed) {
    return { duplicate: false, handled: true };
  }

  // Best-effort read receipt.
  if (identity) {
    void markRead(message.waMessageId).catch(() => null);
  }

  try {
    if (message.messageType === "image" && message.mediaId) {
      if (identity && !identity.opted_out_at) {
        await processInboundImage({
          identity,
          mediaId: message.mediaId,
          caption: message.text || undefined,
          waMessageId: message.waMessageId,
        });
        return { duplicate: false, handled: true };
      }
      // Unlinked/opted-out image senders still get the router's guidance text.
    }

    const routed = await routeInboundMessage({
      waId: message.from,
      text: message.text,
      messageType: message.messageType,
      waMessageId: message.waMessageId,
      identity,
    });

    for (let i = 0; i < routed.replies.length; i++) {
      const reply = routed.replies[i]!;
      if (routed.identityId) {
        await sendWhatsAppReply({
          identityId: routed.identityId,
          text: reply,
          dedupeKey: `inbound:${message.waMessageId}:${i}`,
        });
      } else {
        await sendUnlinkedReply(admin, message.from, reply);
      }
    }
    return { duplicate: false, handled: true };
  } catch (err) {
    console.error("[whatsapp] inbound processing failed", {
      messageType: message.messageType,
      error: err instanceof Error ? err.message : "unknown",
    });
    return { duplicate: false, handled: false };
  }
}

export async function processWhatsAppWebhookEvents(payload: {
  messages: ParsedWhatsAppMessage[];
  statuses: ParsedWhatsAppStatus[];
}): Promise<{ processedMessages: number; processedStatuses: number }> {
  let processedMessages = 0;
  let processedStatuses = 0;

  for (const status of payload.statuses) {
    try {
      await processWhatsAppStatus(status);
      processedStatuses += 1;
    } catch (err) {
      console.error("[whatsapp] status update failed", {
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  for (const message of payload.messages) {
    try {
      const result = await processWhatsAppInboundMessage(message);
      if (result.handled) processedMessages += 1;
    } catch (err) {
      console.error("[whatsapp] message event failed", {
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  return { processedMessages, processedStatuses };
}
