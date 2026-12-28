import { NextResponse } from "next/server";
import { z } from "zod";
import { ianaTimezoneSchema } from "@/lib/schemas/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  timezone: ianaTimezoneSchema.default("America/Los_Angeles"),
  orgId: z
    .string()
    .uuid()
    .default("11111111-1111-4111-8111-111111111111"),
});

/**
 * Self-service patient registration endpoint.
 * Security invariant: self-registration ALWAYS creates a `patient` account only —
 * staff roles (clinician, scheduler, org_admin) can never be self-assigned.
 */
export async function POST(request: Request) {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase server environment is not configured." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid registration details." },
      { status: 400 },
    );
  }

  const { fullName, email, password, timezone, orgId } = parsed.data;

  // Verify clinic org exists
  const { data: org } = await admin
    .from("organizations")
    .select("id")
    .eq("id", orgId)
    .maybeSingle();

  if (!org) {
    return NextResponse.json(
      { error: "Selected clinic organization does not exist. Run seed.sql first." },
      { status: 400 },
    );
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (createErr || !created.user) {
    const status = createErr?.message?.toLowerCase().includes("already") ? 409 : 400;
    return NextResponse.json(
      { error: createErr?.message ?? "Could not create account." },
      { status },
    );
  }

  const userId = created.user.id;

  const { error: profErr } = await admin.from("profiles").insert({
    id: userId,
    full_name: fullName,
    timezone,
  });

  if (profErr) {
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: "Failed to initialize user profile." },
      { status: 500 },
    );
  }

  const { data: patientRow, error: patErr } = await admin
    .from("patient_profiles")
    .insert({
      user_id: userId,
      home_org_id: org.id,
      display_name: fullName,
    })
    .select("id")
    .single();

  if (patErr || !patientRow) {
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: "Failed to initialize patient record." },
      { status: 500 },
    );
  }

  await admin.from("patient_authorizations").insert({
    patient_id: patientRow.id,
    org_id: org.id,
    clinician_user_id: null,
    scope: "schedule",
    granted_by: userId,
  });

  await admin.from("audit_logs").insert({
    org_id: org.id,
    actor_user_id: userId,
    actor_role: "patient",
    action: "PATIENT_REGISTERED",
    target_type: "patient_profile",
    target_id: patientRow.id,
    outcome: "allowed",
  });

  return NextResponse.json({ created: true, userId }, { status: 201 });
}
