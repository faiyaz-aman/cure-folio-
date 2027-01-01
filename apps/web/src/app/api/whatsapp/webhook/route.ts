import { after, NextResponse } from "next/server";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { parseWhatsAppWebhook } from "@/lib/whatsapp/parser";
import { verifyWhatsAppSignature } from "@/lib/whatsapp/signature";
import { processWhatsAppWebhookEvents } from "@/lib/whatsapp/webhook-processor";

export const maxDuration = 60;

/**
 * Meta WhatsApp Cloud API webhook verification challenge.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const cfg = getWhatsAppConfig();

  if (!cfg.verifyToken) {
    return NextResponse.json(
      { error: "WhatsApp webhook is not configured." },
      { status: 503 },
    );
  }

  if (mode === "subscribe" && token === cfg.verifyToken && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return new NextResponse("Forbidden", { status: 403 });
}

/**
 * Inbound WhatsApp webhook. Verifies the HMAC signature over the raw body,
 * dedupes/processes in the background via after(), and returns 200 fast.
 */
export async function POST(request: Request) {
  const cfg = getWhatsAppConfig();
  if (!cfg.appSecret) {
    return NextResponse.json(
      { error: "WhatsApp webhook is not configured." },
      { status: 503 },
    );
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyWhatsAppSignature(rawBody, signature, cfg.appSecret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = parseWhatsAppWebhook(payload);

  if (parsed.messages.length > 0 || parsed.statuses.length > 0) {
    after(async () => {
      try {
        await processWhatsAppWebhookEvents(parsed);
      } catch (err) {
        console.error("[whatsapp] webhook background processing failed", {
          error: err instanceof Error ? err.message : "unknown",
        });
      }
    });
  }

  return NextResponse.json({ received: true });
}
