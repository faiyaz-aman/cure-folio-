import "server-only";

import type { SupabaseAdminClient } from "@/lib/supabase/admin";

/** Insert a PHI-free audit log entry for a WhatsApp agent event. */
export async function logWhatsAppAudit(
  admin: SupabaseAdminClient,
  params: {
    userId?: string | null;
    orgId?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    outcome?: "allowed" | "denied";
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await admin.from("audit_logs").insert({
    org_id: params.orgId ?? null,
    actor_user_id: params.userId ?? null,
    actor_role: "patient",
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId ?? null,
    outcome: params.outcome ?? "allowed",
    metadata: params.metadata ?? {},
  });
  if (error) {
    // Audit failures must not break the user's request; log the code only.
    console.error("[whatsapp] audit log insert failed", {
      action: params.action,
      code: error.code,
    });
  }
}

/** Resolve the patient's home org for audit logs. */
export async function getPatientOrgId(
  admin: SupabaseAdminClient,
  userId: string,
): Promise<string | null> {
  const { data } = await admin
    .from("patient_profiles")
    .select("home_org_id")
    .eq("user_id", userId)
    .maybeSingle();
  return (data?.home_org_id as string | null) ?? null;
}
