import { NextResponse } from "next/server";
import { processQueuedOcrJobs } from "@/lib/ocr/queue";
import { getWhatsAppConfig, isWhatsAppSendConfigured } from "@/lib/whatsapp/config";
import { processWhatsAppOutbound, pruneWhatsAppData } from "@/lib/whatsapp/outbound";

export const maxDuration = 60;

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authHeader = request.headers.get("authorization");
  if (authHeader === `Bearer ${secret}`) return true;

  const customHeader = request.headers.get("x-cron-secret");
  return customHeader === secret;
}

async function handleCron(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cfg = getWhatsAppConfig();
  const outbound = isWhatsAppSendConfigured()
    ? await processWhatsAppOutbound({ limit: 20 })
    : { processed: 0, sent: 0, failed: 0 };
  const pruned = await pruneWhatsAppData(cfg.retentionDays);

  // Recovery for OCR jobs interrupted mid-flight; notifications are sent by
  // the OCR pipeline itself (including WhatsApp-originated prescriptions).
  const ocr = await processQueuedOcrJobs(2).catch(() => ({
    processed: 0,
    succeeded: 0,
  }));

  return NextResponse.json({
    ok: true,
    outbound,
    pruned,
    ocr,
  });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
