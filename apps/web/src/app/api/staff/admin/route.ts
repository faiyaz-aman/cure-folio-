import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const grantSchema = z.object({
  patientId: z.string().uuid(),
  orgId: z.string().uuid(),
  clinicianUserId: z.string().uuid().nullable(),
  scope: z.enum(["clinical", "schedule"]),
});

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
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

  const { data: memberships, error: memErr } = await supabase
    .from("org_memberships")
    .select("id, org_id, user_id, role, active, created_at")
    .order("created_at", { ascending: true });

  if (memErr) {
    return NextResponse.json({ error: memErr.message }, { status: 403 });
  }

  const { data: authorizations } = await supabase
    .from("patient_authorizations")
    .select("id, patient_id, org_id, clinician_user_id, scope, granted_at, revoked_at")
    .order("granted_at", { ascending: false })
    .limit(50);

  return NextResponse.json({
    memberships: memberships ?? [],
    authorizations: authorizations ?? [],
  });
}

export async function POST(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = grantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid grant payload." },
      { status: 400 },
    );
  }

  const { patientId, orgId, clinicianUserId, scope } = parsed.data;

  // RLS enforces that only patient owner or org_admin can insert patient_authorizations
  const { data, error } = await supabase
    .from("patient_authorizations")
    .insert({
      patient_id: patientId,
      org_id: orgId,
      clinician_user_id: clinicianUserId,
      scope,
      granted_by: user.id,
    })
    .select("id, scope, granted_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await admin.from("audit_logs").insert({
    org_id: orgId,
    actor_user_id: user.id,
    action: "PATIENT_AUTHORIZATION_GRANTED",
    target_type: "patient_authorization",
    target_id: data.id,
    outcome: "allowed",
    metadata: { scope },
  });

  return NextResponse.json({ authorization: data }, { status: 201 });
}
