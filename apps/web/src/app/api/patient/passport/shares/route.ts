import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const createShareSchema = z.object({
  recipientLabel: z.string().trim().max(120).optional(),
  expiresInHours: z.number().min(1).max(720).default(24),
  selectedPrescriptions: z.array(z.string().uuid()).default([]),
  selectedLabReports: z.array(z.string().uuid()).default([]),
  selectedMedications: z.array(z.string().uuid()).default([]),
});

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

  const parsed = createShareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid share request." },
      { status: 400 },
    );
  }

  const totalSelected =
    parsed.data.selectedPrescriptions.length +
    parsed.data.selectedLabReports.length +
    parsed.data.selectedMedications.length;

  if (totalSelected === 0) {
    return NextResponse.json(
      { error: "Select at least one prescription, lab report, or medication to share." },
      { status: 400 },
    );
  }

  const { data: patient } = await supabase
    .from("patient_profiles")
    .select("id, home_org_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!patient?.id) {
    return NextResponse.json({ error: "Patient profile not found." }, { status: 403 });
  }

  const shareToken = randomBytes(24).toString("hex");
  const expiresAt = new Date(
    Date.now() + parsed.data.expiresInHours * 3600 * 1000,
  ).toISOString();

  const { data: share, error } = await supabase
    .from("passport_shares")
    .insert({
      patient_id: patient.id,
      user_id: user.id,
      share_token: shareToken,
      recipient_label: parsed.data.recipientLabel || "Visiting clinician",
      selected_prescriptions: parsed.data.selectedPrescriptions,
      selected_lab_reports: parsed.data.selectedLabReports,
      selected_medications: parsed.data.selectedMedications,
      expires_at: expiresAt,
    })
    .select("*")
    .single();

  if (error || !share) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create sharing link." },
      { status: 500 },
    );
  }

  if (patient.home_org_id) {
    await admin.from("audit_logs").insert({
      org_id: patient.home_org_id,
      actor_user_id: user.id,
      actor_role: "patient",
      action: "PASSPORT_SHARE_CREATED",
      target_type: "passport_share",
      target_id: share.id,
      outcome: "allowed",
      metadata: {
        expires_at: expiresAt,
        record_count: totalSelected,
      },
    });
  }

  return NextResponse.json({
    share: { ...share, accessLogs: [] },
    shareUrl: `/passport/${shareToken}`,
  });
}
