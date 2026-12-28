import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  SIGNED_URL_TTL_SECONDS,
  STORAGE_BUCKET_SCANS,
} from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Issues a short-lived signed URL ONLY after verifying RLS authorization via the
 * user-scoped Supabase client, and logs every access in immutable audit_logs.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  // Step 1: Authorization check enforced via RLS (schedulers, other patients, other orgs get 0 rows).
  const { data: prescription, error } = await supabase
    .from("prescriptions")
    .select("id, org_id, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (error || !prescription) {
    await admin.from("audit_logs").insert({
      actor_user_id: user.id,
      action: "SIGNED_URL_REQUEST",
      target_type: "prescription",
      target_id: id,
      outcome: "denied",
    });
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Step 2: Mint short-lived signed URL
  const { data: signed, error: signError } = await admin.storage
    .from(STORAGE_BUCKET_SCANS)
    .createSignedUrl(prescription.storage_path, SIGNED_URL_TTL_SECONDS);

  if (signError || !signed?.signedUrl) {
    return NextResponse.json(
      { error: "Could not issue signed URL." },
      { status: 500 },
    );
  }

  // Step 3: Record immutable access audit log
  await admin.from("audit_logs").insert({
    org_id: prescription.org_id,
    actor_user_id: user.id,
    action: "SIGNED_URL_ISSUED",
    target_type: "prescription",
    target_id: prescription.id,
    outcome: "allowed",
    metadata: { ttl_seconds: SIGNED_URL_TTL_SECONDS },
  });

  return NextResponse.json({
    signedUrl: signed.signedUrl,
    expiresInSeconds: SIGNED_URL_TTL_SECONDS,
  });
}
