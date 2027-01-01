export interface ParsedWhatsAppMessage {
  from: string;
  waMessageId: string;
  messageType: string;
  text: string;
  mediaId: string | null;
  mediaMimeType: string | null;
  timestamp: string | null;
  contactName: string | null;
}

export interface ParsedWhatsAppStatus {
  waMessageId: string;
  status: string;
  recipientId: string | null;
  timestamp: string | null;
  errors: unknown;
}

export interface ParsedWhatsAppWebhook {
  messages: ParsedWhatsAppMessage[];
  statuses: ParsedWhatsAppStatus[];
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Normalize Meta WhatsApp Cloud API webhook payloads into flat message and
 * delivery-status events. Unknown/unsupported message types are preserved
 * with an empty text so the router can reply with guidance.
 */
export function parseWhatsAppWebhook(payload: unknown): ParsedWhatsAppWebhook {
  const messages: ParsedWhatsAppMessage[] = [];
  const statuses: ParsedWhatsAppStatus[] = [];

  const root = asRecord(payload);
  if (!root) return { messages, statuses };

  for (const entryRaw of asArray(root.entry)) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;

    for (const changeRaw of asArray(entry.changes)) {
      const change = asRecord(changeRaw);
      if (!change) continue;
      const field = asString(change.field);
      if (field && field !== "messages") continue;

      const value = asRecord(change.value);
      if (!value) continue;

      const contacts = new Map<string, string>();
      for (const contactRaw of asArray(value.contacts)) {
        const contact = asRecord(contactRaw);
        if (!contact) continue;
        const waId = asString(contact.wa_id);
        const profile = asRecord(contact.profile);
        const name = asString(profile?.name);
        if (waId && name) contacts.set(waId, name);
      }

      for (const msgRaw of asArray(value.messages)) {
        const msg = asRecord(msgRaw);
        if (!msg) continue;
        const from = asString(msg.from) ?? "";
        const waMessageId = asString(msg.id) ?? "";
        if (!from || !waMessageId) continue;

        const messageType = asString(msg.type) ?? "unknown";
        let text = "";
        let mediaId: string | null = null;
        let mediaMimeType: string | null = null;

        if (messageType === "text") {
          text = asString(asRecord(msg.text)?.body) ?? "";
        } else if (messageType === "image") {
          const image = asRecord(msg.image);
          mediaId = asString(image?.id);
          mediaMimeType = asString(image?.mime_type);
          text = asString(image?.caption) ?? "";
        } else if (messageType === "document") {
          // Documents are not accepted as prescription photos; surface the
          // caption (if any) and leave media unprocessed.
          const doc = asRecord(msg.document);
          text = asString(doc?.caption) ?? "";
        } else if (messageType === "interactive") {
          const interactive = asRecord(msg.interactive);
          const reply = asRecord(interactive?.button_reply) ??
            asRecord(interactive?.list_reply);
          text = asString(reply?.id) ?? asString(reply?.title) ?? "";
        } else if (messageType === "button") {
          const button = asRecord(msg.button);
          text = asString(button?.payload) ?? asString(button?.text) ?? "";
        } else if (messageType === "reaction") {
          // Reactions are not actionable conversation turns.
          text = "";
        }

        messages.push({
          from,
          waMessageId,
          messageType,
          text: text.trim(),
          mediaId,
          mediaMimeType,
          timestamp: asString(msg.timestamp),
          contactName: contacts.get(from) ?? null,
        });
      }

      for (const statusRaw of asArray(value.statuses)) {
        const status = asRecord(statusRaw);
        if (!status) continue;
        const waMessageId = asString(status.id);
        const nextStatus = asString(status.status);
        if (!waMessageId || !nextStatus) continue;
        statuses.push({
          waMessageId,
          status: nextStatus,
          recipientId: asString(status.recipient_id),
          timestamp: asString(status.timestamp),
          errors: status.errors ?? null,
        });
      }
    }
  }

  return { messages, statuses };
}
