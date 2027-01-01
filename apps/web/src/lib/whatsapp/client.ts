import "server-only";

import { MAX_UPLOAD_BYTES } from "@/lib/schemas/domain";
import { getWhatsAppConfig } from "./config";

export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "WhatsAppApiError";
  }
}

export interface WhatsAppButton {
  id: string;
  title: string;
}

export interface SendMessageResult {
  messageId: string | null;
}

interface GraphErrorBody {
  error?: {
    message?: string;
    code?: number;
    error_subcode?: number;
    type?: string;
  };
}

function requireSendConfig(): {
  accessToken: string;
  phoneNumberId: string;
  graphVersion: string;
} {
  const cfg = getWhatsAppConfig();
  if (!cfg.accessToken || !cfg.phoneNumberId) {
    throw new WhatsAppApiError(
      "WhatsApp Cloud API is not configured on the server.",
      "WHATSAPP_NOT_CONFIGURED",
    );
  }
  return {
    accessToken: cfg.accessToken,
    phoneNumberId: cfg.phoneNumberId,
    graphVersion: cfg.graphVersion,
  };
}

async function parseGraphError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as GraphErrorBody;
    return (
      body.error?.message ||
      `WhatsApp Graph API request failed with status ${response.status}.`
    );
  } catch {
    return `WhatsApp Graph API request failed with status ${response.status}.`;
  }
}

async function postGraph(
  path: string,
  body: Record<string, unknown>,
): Promise<SendMessageResult> {
  const { accessToken, graphVersion } = requireSendConfig();
  const url = `https://graph.facebook.com/${graphVersion}/${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new WhatsAppApiError(
      err instanceof Error ? err.message : "WhatsApp Graph API network error.",
      "WHATSAPP_NETWORK_ERROR",
    );
  }

  if (!response.ok) {
    throw new WhatsAppApiError(
      await parseGraphError(response),
      "WHATSAPP_GRAPH_ERROR",
      response.status,
    );
  }

  const json = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
  };
  return { messageId: json.messages?.[0]?.id ?? null };
}

/** Send a free-form text reply (valid inside the 24-hour customer service window). */
export async function sendText(
  to: string,
  body: string,
): Promise<SendMessageResult> {
  const { phoneNumberId } = requireSendConfig();
  const text = body.trim().slice(0, 4096);
  if (!text) {
    throw new WhatsAppApiError("Message body is empty.", "EMPTY_MESSAGE");
  }
  return postGraph(`${phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { preview_url: true, body: text },
  });
}

/** Send up to 3 quick-reply buttons. Button ids should equal command keywords. */
export async function sendButtons(
  to: string,
  body: string,
  buttons: WhatsAppButton[],
): Promise<SendMessageResult> {
  const { phoneNumberId } = requireSendConfig();
  const validButtons = buttons
    .filter((b) => b.id.trim() && b.title.trim())
    .slice(0, 3)
    .map((b) => ({
      type: "reply",
      reply: {
        id: b.id.trim().slice(0, 256),
        title: b.title.trim().slice(0, 20),
      },
    }));

  if (validButtons.length === 0) return sendText(to, body);

  return postGraph(`${phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.trim().slice(0, 1024) },
      action: { buttons: validButtons },
    },
  });
}

/** Download media immediately (Meta media URLs expire quickly). */
export async function downloadMedia(mediaId: string): Promise<{
  buffer: Buffer;
  mimeType: string;
  byteSize: number;
}> {
  const { accessToken, graphVersion } = requireSendConfig();
  const metadataUrl = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(mediaId)}`;

  let metadataResponse: Response;
  try {
    metadataResponse = await fetch(metadataUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new WhatsAppApiError(
      err instanceof Error ? err.message : "Could not reach WhatsApp media API.",
      "WHATSAPP_NETWORK_ERROR",
    );
  }

  if (!metadataResponse.ok) {
    throw new WhatsAppApiError(
      await parseGraphError(metadataResponse),
      "WHATSAPP_MEDIA_METADATA_FAILED",
      metadataResponse.status,
    );
  }

  const metadata = (await metadataResponse.json()) as {
    url?: string;
    mime_type?: string;
    file_size?: number;
  };
  if (!metadata.url) {
    throw new WhatsAppApiError(
      "WhatsApp media metadata did not include a download URL.",
      "WHATSAPP_MEDIA_URL_MISSING",
    );
  }
  if (
    typeof metadata.file_size === "number" &&
    metadata.file_size > MAX_UPLOAD_BYTES
  ) {
    throw new WhatsAppApiError(
      "Media exceeds the maximum allowed size.",
      "MEDIA_TOO_LARGE",
    );
  }

  let mediaResponse: Response;
  try {
    mediaResponse = await fetch(metadata.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new WhatsAppApiError(
      err instanceof Error ? err.message : "Could not download WhatsApp media.",
      "WHATSAPP_NETWORK_ERROR",
    );
  }

  if (!mediaResponse.ok) {
    throw new WhatsAppApiError(
      await parseGraphError(mediaResponse),
      "WHATSAPP_MEDIA_DOWNLOAD_FAILED",
      mediaResponse.status,
    );
  }

  const arrayBuffer = await mediaResponse.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new WhatsAppApiError(
      "Media exceeds the maximum allowed size.",
      "MEDIA_TOO_LARGE",
    );
  }

  return {
    buffer,
    mimeType:
      metadata.mime_type ||
      mediaResponse.headers.get("content-type") ||
      "application/octet-stream",
    byteSize: buffer.byteLength,
  };
}

/** Mark an inbound message as read (best effort). */
export async function markRead(messageId: string): Promise<void> {
  const { phoneNumberId } = requireSendConfig();
  await postGraph(`${phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: messageId,
  });
}
