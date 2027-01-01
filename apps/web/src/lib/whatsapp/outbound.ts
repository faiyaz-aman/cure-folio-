import "server-only";

import { createSupabaseAdminClient, type SupabaseAdminClient } from "@/lib/supabase/admin";
import {
  sendButtons,
  sendText,
  WhatsAppApiError,
  type WhatsAppButton,
} from "./client";

const MAX_OUTBOUND_ATTEMPTS = 3;

export interface OutboundPayload {
  text: string;
  buttons?: WhatsAppButton[];
}

export interface EnqueueOutboundParams {
  identityId: string;
  kind?: "text" | "buttons";
  payload: OutboundPayload;
  relatedPrescriptionId?: string | null;
  relatedReminderInstanceId?: string | null;
  dedupeKey?: string | null;
  nextAttemptAt?: string | null;
}

/**
 * Insert an outbound message into the durable queue. If `dedupeKey` already
 * exists, returns the existing row without creating a duplicate.
 */
export async function enqueueOutbound(
  params: EnqueueOutboundParams,
): Promise<{ id: string | null; created: boolean }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { id: null, created: false };

  const { data, error } = await admin
    .from("whatsapp_outbound")
    .insert({
      identity_id: params.identityId,
      kind: params.kind ?? (params.payload.buttons?.length ? "buttons" : "text"),
      payload: params.payload,
      status: "queued",
      next_attempt_at: params.nextAttemptAt ?? new Date().toISOString(),
      related_prescription_id: params.relatedPrescriptionId ?? null,
      related_reminder_instance_id: params.relatedReminderInstanceId ?? null,
      dedupe_key: params.dedupeKey ?? null,
    })
    .select("id")
    .single();

  if (!error && data) return { id: data.id as string, created: true };

  if (error?.code === "23505" && params.dedupeKey) {
    const { data: existing } = await admin
      .from("whatsapp_outbound")
      .select("id")
      .eq("dedupe_key", params.dedupeKey)
      .maybeSingle();
    return { id: (existing?.id as string | undefined) ?? null, created: false };
  }

  return { id: null, created: false };
}

interface OutboundRow {
  id: string;
  identity_id: string;
  kind: "text" | "buttons";
  payload: OutboundPayload;
  status: string;
  attempts: number;
}

async function processRow(
  admin: SupabaseAdminClient,
  row: OutboundRow,
): Promise<"sent" | "failed" | "skipped"> {
  if (row.status === "sent" || row.status === "dead") return "skipped";

  const { data: identity } = await admin
    .from("whatsapp_identities")
    .select("id, wa_id, status")
    .eq("id", row.identity_id)
    .maybeSingle();

  if (!identity || identity.status !== "active") {
    await admin
      .from("whatsapp_outbound")
      .update({ status: "dead", last_error: "identity_inactive" })
      .eq("id", row.id);
    return "skipped";
  }

  const text = typeof row.payload?.text === "string" ? row.payload.text : "";
  if (!text.trim()) {
    await admin
      .from("whatsapp_outbound")
      .update({ status: "dead", last_error: "empty_payload" })
      .eq("id", row.id);
    return "skipped";
  }

  try {
    const result =
      row.kind === "buttons" && row.payload.buttons?.length
        ? await sendButtons(identity.wa_id as string, text, row.payload.buttons)
        : await sendText(identity.wa_id as string, text);

    await admin
      .from("whatsapp_outbound")
      .update({
        status: "sent",
        attempts: (row.attempts ?? 0) + 1,
        last_error: null,
      })
      .eq("id", row.id);

    const waMessageId =
      result.messageId || `local-outbound:${row.id}`;
    const { error: logErr } = await admin.from("whatsapp_messages").insert({
      identity_id: row.identity_id,
      wa_message_id: waMessageId,
      direction: "outbound",
      message_type: row.kind,
      body: text,
      status: "sent",
      metadata: { outbound_id: row.id },
    });
    if (logErr && logErr.code !== "23505") {
      console.error("[whatsapp] outbound message log failed", {
        outboundId: row.id,
        code: logErr.code,
      });
    }

    return "sent";
  } catch (err) {
    const attempts = (row.attempts ?? 0) + 1;
    const isDead = attempts >= MAX_OUTBOUND_ATTEMPTS;
    const errorMessage =
      err instanceof Error ? err.message : "Outbound send failed.";
    const delayMs = Math.min(15 * 60_000, 30_000 * 2 ** (attempts - 1));
    await admin
      .from("whatsapp_outbound")
      .update({
        status: isDead ? "dead" : "failed",
        attempts,
        last_error: errorMessage.slice(0, 500),
        next_attempt_at: new Date(Date.now() + delayMs).toISOString(),
      })
      .eq("id", row.id);

    console.error("[whatsapp] outbound send failed", {
      outboundId: row.id,
      code: err instanceof WhatsAppApiError ? err.code : "UNKNOWN",
      attempts,
    });
    return "failed";
  }
}

/** Process due queued/failed outbound rows (used by webhook after() and cron). */
export async function processWhatsAppOutbound(options?: {
  limit?: number;
  identityId?: string;
  outboundId?: string;
}): Promise<{ processed: number; sent: number; failed: number }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { processed: 0, sent: 0, failed: 0 };

  const limit = Math.min(Math.max(options?.limit ?? 10, 1), 50);
  let rows: OutboundRow[] = [];

  if (options?.outboundId) {
    const { data } = await admin
      .from("whatsapp_outbound")
      .select("id, identity_id, kind, payload, status, attempts")
      .eq("id", options.outboundId)
      .maybeSingle();
    if (data) rows = [data as OutboundRow];
  } else {
    let query = admin
      .from("whatsapp_outbound")
      .select("id, identity_id, kind, payload, status, attempts")
      .in("status", ["queued", "failed"])
      .lte("next_attempt_at", new Date().toISOString())
      .order("next_attempt_at", { ascending: true })
      .limit(limit);
    if (options?.identityId) {
      query = query.eq("identity_id", options.identityId);
    }
    const { data } = await query;
    rows = (data ?? []) as OutboundRow[];
  }

  let processed = 0;
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    const outcome = await processRow(admin, row);
    if (outcome === "skipped") continue;
    processed += 1;
    if (outcome === "sent") sent += 1;
    else failed += 1;
  }
  return { processed, sent, failed };
}

/** Enqueue a reply and try to send it immediately. */
export async function sendWhatsAppReply(params: {
  identityId: string;
  text: string;
  buttons?: WhatsAppButton[];
  dedupeKey?: string | null;
  relatedPrescriptionId?: string | null;
  relatedReminderInstanceId?: string | null;
}): Promise<{ id: string | null; sent: boolean }> {
  const payload: OutboundPayload = {
    text: params.text,
    ...(params.buttons?.length ? { buttons: params.buttons } : {}),
  };
  const queued = await enqueueOutbound({
    identityId: params.identityId,
    kind: params.buttons?.length ? "buttons" : "text",
    payload,
    dedupeKey: params.dedupeKey,
    relatedPrescriptionId: params.relatedPrescriptionId,
    relatedReminderInstanceId: params.relatedReminderInstanceId,
  });

  if (!queued.id) return { id: null, sent: false };
  if (!queued.created) {
    // Deduplicated row may still be waiting to send; attempt it.
    const result = await processWhatsAppOutbound({ outboundId: queued.id });
    return { id: queued.id, sent: result.sent > 0 };
  }

  const result = await processWhatsAppOutbound({ outboundId: queued.id });
  return { id: queued.id, sent: result.sent > 0 };
}

/** Prune message bodies/media references older than the retention window. */
export async function pruneWhatsAppData(retentionDays: number): Promise<{
  cutoff: string;
  prunedBodies: number;
  prunedMedia: number;
  prunedOutbound: number;
  deletedLinkCodes: number;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      cutoff: new Date().toISOString(),
      prunedBodies: 0,
      prunedMedia: 0,
      prunedOutbound: 0,
      deletedLinkCodes: 0,
    };
  }
  const days = Math.min(Math.max(Math.trunc(retentionDays || 60), 30), 90);
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();

  const [{ data: bodyRows }, { data: mediaRows }, { data: outboundRows }] =
    await Promise.all([
      admin
        .from("whatsapp_messages")
        .update({ body: null })
        .lt("created_at", cutoff)
        .not("body", "is", null)
        .select("id"),
      admin
        .from("whatsapp_messages")
        .update({ media_id: null })
        .lt("created_at", cutoff)
        .not("media_id", "is", null)
        .select("id"),
      admin
        .from("whatsapp_outbound")
        .update({ payload: {} })
        .lt("created_at", cutoff)
        .in("status", ["sent", "dead"])
        .select("id"),
    ]);

  const { data: codeRows } = await admin
    .from("whatsapp_link_codes")
    .delete()
    .lt("expires_at", new Date(Date.now() - 86_400_000).toISOString())
    .select("id");

  return {
    cutoff,
    prunedBodies: bodyRows?.length ?? 0,
    prunedMedia: mediaRows?.length ?? 0,
    prunedOutbound: outboundRows?.length ?? 0,
    deletedLinkCodes: codeRows?.length ?? 0,
  };
}
