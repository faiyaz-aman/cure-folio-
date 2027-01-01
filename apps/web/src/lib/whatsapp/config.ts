import "server-only";

export interface WhatsAppConfig {
  accessToken: string | null;
  phoneNumberId: string | null;
  businessAccountId: string | null;
  appSecret: string | null;
  verifyToken: string | null;
  graphVersion: string;
  businessNumber: string | null;
  retentionDays: number;
}

export function getWhatsAppConfig(): WhatsAppConfig {
  const retentionRaw = Number(process.env.WHATSAPP_RETENTION_DAYS || 60);
  const retentionDays = Number.isFinite(retentionRaw)
    ? Math.min(Math.max(Math.trunc(retentionRaw), 30), 90)
    : 60;
  return {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || null,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || null,
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || null,
    appSecret: process.env.WHATSAPP_APP_SECRET || null,
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || null,
    graphVersion: process.env.WHATSAPP_GRAPH_VERSION || "v22.0",
    businessNumber: process.env.WHATSAPP_BUSINESS_NUMBER || null,
    retentionDays,
  };
}

export function isWhatsAppSendConfigured(): boolean {
  const cfg = getWhatsAppConfig();
  return Boolean(cfg.accessToken && cfg.phoneNumberId);
}

export function isWhatsAppWebhookConfigured(): boolean {
  const cfg = getWhatsAppConfig();
  return Boolean(cfg.appSecret && cfg.verifyToken);
}

export function isWhatsAppConfigured(): boolean {
  return isWhatsAppSendConfigured() && isWhatsAppWebhookConfigured();
}
