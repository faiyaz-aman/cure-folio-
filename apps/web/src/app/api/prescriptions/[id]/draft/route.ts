import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const draftItemSchema = z.object({
  id: z.string().uuid(),
  medicationName: z.string().trim().min(1, "Medication name is required."),
  strengthValue: z.string().trim().nullable(),
  strengthUnit: z.string().trim().nullable(),
  doseValue: z.string().trim().nullable(),
  doseUnit: z.string().trim().nullable(),
  route: z.string().trim().nullable(),
  frequency: z.string().trim().nullable(),
  durationText: z.string().trim().nullable(),
  originalDirections: z.string().trim().nullable(),
  isPrn: z.boolean(),
});

const patchDraftSchema = z.object({
  confirm: z.boolean().optional().default(true),
  medications: z.array(draftItemSchema).min(1),
});

/**
 * Patient draft & medicine-name verification endpoint.
 * - Saves verified medicine names directly wrt the prescription (`prescriptions.verified_medicine_names`)
 *   and links each medication row to `prescription_id`.
 * - Preserves safety boundary: patient verification sets `source_type = 'patient_reported'`
 *   and `verification_state = 'unverified'` (`active_for_reminders = false` until clinician approves).
 */
export async function PATCH(
  request: Request,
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
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchDraftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid draft payload." },
      { status: 400 },
    );
  }

  const { data: rx } = await supabase
    .from("prescriptions")
    .select("id, org_id")
    .eq("id", id)
    .maybeSingle();

  if (!rx) {
    return NextResponse.json({ error: "Forbidden or not found" }, { status: 403 });
  }

  const verifiedAt = new Date().toISOString();
  const verifiedNames: string[] = [];

  for (const med of parsed.data.medications) {
    verifiedNames.push(med.medicationName);

    const { error: updErr } = await supabase
      .from("medications")
      .update({
        medication_name: med.medicationName,
        strength_value: med.strengthValue,
        strength_unit: med.strengthUnit,
        dose_value: med.doseValue,
        dose_unit: med.doseUnit,
        route: med.route,
        frequency: med.frequency,
        duration_text: med.durationText,
        original_directions: med.originalDirections,
        is_prn: med.isPrn,
        flagged_fields: [],
        source_type: "patient_reported",
        verification_state: "unverified",
        active_for_reminders: false,
        author_user_id: user.id,
        ...(parsed.data.confirm ? { patient_verified_at: verifiedAt } : {}),
      })
      .eq("id", med.id)
      .eq("prescription_id", id);

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 403 });
    }
  }

  // Persist verified medicine names directly wrt the prescription
  await admin
    .from("prescriptions")
    .update({
      verified_medicine_names: verifiedNames,
      source_type: "patient_reported",
    })
    .eq("id", id);

  await admin.from("audit_logs").insert({
    org_id: rx.org_id,
    actor_user_id: user.id,
    actor_role: "patient",
    action: parsed.data.confirm
      ? "PATIENT_VERIFIED_MEDICINES"
      : "PATIENT_DRAFT_SAVED",
    target_type: "prescription",
    target_id: id,
    outcome: "allowed",
    metadata: { verified_count: verifiedNames.length },
  });

  return NextResponse.json({
    saved: true,
    verifiedMedicineNames: verifiedNames,
    verificationState: "unverified",
  });
}
