import "server-only";

import { createHmac, randomInt } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logWhatsAppAudit } from "./audit";

export interface WhatsAppIdentity {
  id: string;
  user_id: string;
  phone_e164: string;
  wa_id: string;
  status: "active" | "revoked";
  opted_in_at: string | null;
  opted_out_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppConversation {
  id: string;
  identity_id: string;
  state: string;
  context: Record<string, unknown>;
  last_inbound_at: string | null;
  created_at: string;
  updated_at: string;
}

const LINK_CODE_TTL_MS = 10 * 60 * 1000;

export function normalizeWaId(input: string): string {
  const digits = input.replace(/\D/g, "");
  return digits.replace(/^00/, "");
}

export function toE164(waId: string): string {
  return `+${normalizeWaId(waId)}`;
}

export function hashLinkCode(
  code: string,
  secret = process.env.WHATSAPP_LINK_CODE_PEPPER ||
    process.env.WHATSAPP_APP_SECRET ||
    "carefolio-whatsapp-link-code",
): string {
  return createHmac("sha256", secret).update(code.trim()).digest("hex");
}

/** Generate a single-use 6-digit link code and invalidate previous unused codes. */
export async function generateLinkCode(
  userId: string,
  now = new Date(),
): Promise<
  | { ok: true; code: string; expiresAt: string }
  | { ok: false; error: string }
> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, error: "Supabase is not configured." };

  await admin
    .from("whatsapp_link_codes")
    .update({ used_at: now.toISOString() })
    .eq("user_id", userId)
    .is("used_at", null);

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = new Date(now.getTime() + LINK_CODE_TTL_MS).toISOString();

  const { error } = await admin.from("whatsapp_link_codes").insert({
    user_id: userId,
    code_hash: hashLinkCode(code),
    expires_at: expiresAt,
  });

  if (error) {
    return { ok: false, error: "Could not generate a linking code. Try again." };
  }
  return { ok: true, code, expiresAt };
}

export async function getActiveIdentityForUser(
  userId: string,
): Promise<WhatsAppIdentity | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data } = await admin
    .from("whatsapp_identities")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return (data as WhatsAppIdentity | null) ?? null;
}

export async function getActiveIdentityForPhone(
  rawPhone: string,
): Promise<WhatsAppIdentity | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const waId = normalizeWaId(rawPhone);
  if (!waId) return null;
  const { data } = await admin
    .from("whatsapp_identities")
    .select("*")
    .eq("status", "active")
    .eq("wa_id", waId)
    .maybeSingle();
  return (data as WhatsAppIdentity | null) ?? null;
}

export async function getIdentityById(
  identityId: string,
): Promise<WhatsAppIdentity | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data } = await admin
    .from("whatsapp_identities")
    .select("*")
    .eq("id", identityId)
    .maybeSingle();
  return (data as WhatsAppIdentity | null) ?? null;
}

/**
 * Consume a link code and activate a verified identity for the phone.
 * Revokes any previous active identity for the same user or phone first so
 * the partial unique indexes are respected.
 */
export async function consumeLinkCode(params: {
  code: string;
  waId: string;
  now?: Date;
}): Promise<
  | {
      ok: true;
      identity: WhatsAppIdentity;
      userId: string;
      fullName: string;
    }
  | { ok: false; reason: "invalid" | "expired" | "error" }
> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "error" };

  const code = params.code.trim();
  if (!/^\d{6}$/.test(code)) return { ok: false, reason: "invalid" };
  const waId = normalizeWaId(params.waId);
  if (!waId) return { ok: false, reason: "invalid" };
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const { data: codeRow } = await admin
    .from("whatsapp_link_codes")
    .select("id, user_id")
    .eq("code_hash", hashLinkCode(code))
    .is("used_at", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!codeRow) return { ok: false, reason: "expired" };

  // Single-use: only the request that flips used_at wins.
  const { data: consumed } = await admin
    .from("whatsapp_link_codes")
    .update({ used_at: nowIso, attempts: 1 })
    .eq("id", codeRow.id)
    .is("used_at", null)
    .gt("expires_at", nowIso)
    .select("id, user_id")
    .maybeSingle();

  if (!consumed) return { ok: false, reason: "expired" };

  const userId = consumed.user_id as string;
  const phoneE164 = toE164(waId);

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();

  // Revoke any existing active link for this user or this phone.
  await Promise.all([
    admin
      .from("whatsapp_identities")
      .update({ status: "revoked", opted_out_at: nowIso })
      .eq("user_id", userId)
      .eq("status", "active"),
    admin
      .from("whatsapp_identities")
      .update({ status: "revoked", opted_out_at: nowIso })
      .eq("phone_e164", phoneE164)
      .eq("status", "active"),
  ]);

  const { data: inserted, error: insertErr } = await admin
    .from("whatsapp_identities")
    .insert({
      user_id: userId,
      phone_e164: phoneE164,
      wa_id: waId,
      status: "active",
      opted_in_at: nowIso,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) return { ok: false, reason: "error" };

  const identity = inserted as WhatsAppIdentity;
  const fullName = (profile?.full_name as string | null) ?? "";

  const { data: patient } = await admin
    .from("patient_profiles")
    .select("home_org_id")
    .eq("user_id", userId)
    .maybeSingle();

  await logWhatsAppAudit(admin, {
    userId,
    orgId: (patient?.home_org_id as string | null) ?? null,
    action: "WHATSAPP_LINKED",
    targetType: "whatsapp_identity",
    targetId: identity.id,
    metadata: { channel: "whatsapp" },
  });

  return { ok: true, identity, userId, fullName };
}

export async function disconnectWhatsApp(userId: string): Promise<{
  disconnected: boolean;
  phoneHint: string | null;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { disconnected: false, phoneHint: null };

  const existing = await getActiveIdentityForUser(userId);
  if (!existing) return { disconnected: false, phoneHint: null };

  const nowIso = new Date().toISOString();
  await admin
    .from("whatsapp_identities")
    .update({ status: "revoked", opted_out_at: nowIso })
    .eq("id", existing.id);

  await admin
    .from("whatsapp_outbound")
    .update({
      status: "dead",
      last_error: "identity_revoked",
      updated_at: nowIso,
    })
    .eq("identity_id", existing.id)
    .in("status", ["queued", "failed"]);

  const { data: patient } = await admin
    .from("patient_profiles")
    .select("home_org_id")
    .eq("user_id", userId)
    .maybeSingle();

  await logWhatsAppAudit(admin, {
    userId,
    orgId: (patient?.home_org_id as string | null) ?? null,
    action: "WHATSAPP_DISCONNECTED",
    targetType: "whatsapp_identity",
    targetId: existing.id,
    metadata: { channel: "whatsapp" },
  });

  return { disconnected: true, phoneHint: existing.phone_e164 };
}

export async function setOptOut(identity: WhatsAppIdentity): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  const nowIso = new Date().toISOString();
  await admin
    .from("whatsapp_identities")
    .update({ opted_out_at: nowIso })
    .eq("id", identity.id);
  await admin
    .from("whatsapp_outbound")
    .update({ status: "dead", last_error: "opted_out", updated_at: nowIso })
    .eq("identity_id", identity.id)
    .in("status", ["queued", "failed"]);

  const { data: patient } = await admin
    .from("patient_profiles")
    .select("home_org_id")
    .eq("user_id", identity.user_id)
    .maybeSingle();

  await logWhatsAppAudit(admin, {
    userId: identity.user_id,
    orgId: (patient?.home_org_id as string | null) ?? null,
    action: "WHATSAPP_OPTED_OUT",
    targetType: "whatsapp_identity",
    targetId: identity.id,
    metadata: { channel: "whatsapp" },
  });
}

export async function setOptIn(identity: WhatsAppIdentity): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  const nowIso = new Date().toISOString();
  await admin
    .from("whatsapp_identities")
    .update({ opted_out_at: null, opted_in_at: nowIso })
    .eq("id", identity.id);

  const { data: patient } = await admin
    .from("patient_profiles")
    .select("home_org_id")
    .eq("user_id", identity.user_id)
    .maybeSingle();

  await logWhatsAppAudit(admin, {
    userId: identity.user_id,
    orgId: (patient?.home_org_id as string | null) ?? null,
    action: "WHATSAPP_OPTED_IN",
    targetType: "whatsapp_identity",
    targetId: identity.id,
    metadata: { channel: "whatsapp" },
  });
}

export async function ensureConversation(
  identityId: string,
): Promise<WhatsAppConversation | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data: existing } = await admin
    .from("whatsapp_conversations")
    .select("*")
    .eq("identity_id", identityId)
    .maybeSingle();
  if (existing) return normalizeConversation(existing);

  const { data: inserted, error } = await admin
    .from("whatsapp_conversations")
    .insert({ identity_id: identityId })
    .select("*")
    .single();
  if (!error && inserted) return normalizeConversation(inserted);

  // Race with another concurrent insert: re-read.
  const { data: reread } = await admin
    .from("whatsapp_conversations")
    .select("*")
    .eq("identity_id", identityId)
    .maybeSingle();
  return reread ? normalizeConversation(reread) : null;
}

function normalizeConversation(row: Record<string, unknown>): WhatsAppConversation {
  const contextRaw = row.context;
  return {
    id: row.id as string,
    identity_id: row.identity_id as string,
    state: (row.state as string) || "idle",
    context:
      contextRaw && typeof contextRaw === "object" && !Array.isArray(contextRaw)
        ? (contextRaw as Record<string, unknown>)
        : {},
    last_inbound_at: (row.last_inbound_at as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

export async function updateConversation(
  identityId: string,
  patch: {
    state?: string;
    context?: Record<string, unknown>;
    lastInboundAt?: string | null;
  },
): Promise<WhatsAppConversation | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const current = await ensureConversation(identityId);
  if (!current) return null;

  const { data, error } = await admin
    .from("whatsapp_conversations")
    .update({
      ...(patch.state !== undefined ? { state: patch.state } : {}),
      ...(patch.context !== undefined ? { context: patch.context } : {}),
      ...(patch.lastInboundAt !== undefined
        ? { last_inbound_at: patch.lastInboundAt }
        : {}),
    })
    .eq("identity_id", identityId)
    .select("*")
    .maybeSingle();

  if (error || !data) return current;
  return normalizeConversation(data);
}
