import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Returns the signed-in staff user's active role and org-scoped scheduling options.
 */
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

  const { data: membership } = await supabase
    .from("org_memberships")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("active", true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json(
      { error: "Staff membership required." },
      { status: 403 },
    );
  }

  const [{ data: org }, { data: patients }] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name")
      .eq("id", membership.org_id)
      .maybeSingle(),
    supabase
      .from("patient_profiles")
      .select("id, display_name")
      .eq("home_org_id", membership.org_id)
      .limit(50),
  ]);

  return NextResponse.json({
    userId: user.id,
    role: membership.role,
    orgId: membership.org_id,
    orgName: org?.name ?? "Clinic",
    patients: patients ?? [],
  });
}
