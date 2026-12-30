import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET_SCANS } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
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

  const { id } = await context.params;

  const { data: prescription, error } = await supabase
    .from("prescriptions")
    .select(
      "id, reference_code, patient_id, org_id, scan_type, status, source_type, verification_state, hospital_name, doctor_name, patient_name_on_rx, patient_id_on_rx, prescription_date, prerequisites, verified_medicine_names, overall_confidence, confidence_tier, failure_code, failure_detail, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (!prescription) {
    return NextResponse.json({ error: "Not found or forbidden" }, { status: 404 });
  }

  const [{ data: ocrResult }, { data: medications }] = await Promise.all([
    supabase
      .from("ocr_results")
      .select("id, engine_version, raw_text, boxes, field_provenance, mean_confidence, unresolved_field_count")
      .eq("prescription_id", id)
      .maybeSingle(),
    supabase
      .from("medications")
      .select(
        "id, medication_name, fuzzy_suggestions, strength_value, strength_unit, dose_value, dose_unit, route, frequency, duration_text, original_directions, is_prn, flagged_fields, ocr_confidence, confidence_tier, patient_verified_at, provenance, source_type, verification_state, active_for_reminders",
      )
      .eq("prescription_id", id)
      .order("created_at", { ascending: true }),
  ]);

  return NextResponse.json({
    prescription,
    ocrResult: ocrResult ?? null,
    medications: medications ?? [],
  });
}

export async function DELETE(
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
  const { data: rx } = await supabase
    .from("prescriptions")
    .select("id, org_id, patient_id, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (!rx) {
    return NextResponse.json({ error: "Not found or forbidden" }, { status: 404 });
  }

  // Supersede active reminder schedules & delete pending instances (sent instances have immutable deliveries)
  const { data: medRows } = await admin
    .from("medications")
    .select("id")
    .eq("prescription_id", id);
  const medIds = (medRows ?? []).map((m) => m.id);

  if (medIds.length > 0) {
    const { data: schedRows } = await admin
      .from("reminder_schedules")
      .select("id")
      .in("medication_id", medIds);
    const schedIds = (schedRows ?? []).map((s) => s.id);

    if (schedIds.length > 0) {
      await Promise.all([
        admin
          .from("reminder_schedules")
          .update({ status: "superseded" })
          .in("id", schedIds),
        admin
          .from("reminder_instances")
          .delete()
          .in("schedule_id", schedIds)
          .eq("status", "pending"),
      ]);
    }
  }

  // Delete each scanned medicine. A medication referenced by immutable reminder
  // delivery history cannot be hard-deleted (ON DELETE RESTRICT), so soft-delete
  // it instead: unlink it from the prescription and mark it inactive so it is
  // excluded from the dashboard, timeline, passport, assistant, and interaction checks.
  const medCleanupErrors = await Promise.all(
    medIds.map(async (medId) => {
      const { error: deleteErr } = await admin
        .from("medications")
        .delete()
        .eq("id", medId);
      if (!deleteErr) return null;

      const { error: softDeleteErr } = await admin
        .from("medications")
        .update({
          is_active: false,
          active_for_reminders: false,
          prescription_id: null,
        })
        .eq("id", medId);
      return softDeleteErr ? softDeleteErr.message : null;
    }),
  );
  const medCleanupError = medCleanupErrors.find((message) => message);
  if (medCleanupError) {
    return NextResponse.json({ error: medCleanupError }, { status: 500 });
  }

  const [ocrDelRes] = await Promise.all([
    admin.from("ocr_results").delete().eq("prescription_id", id),
    rx.storage_path
      ? admin.storage.from(STORAGE_BUCKET_SCANS).remove([rx.storage_path])
      : Promise.resolve(null),
  ]);
  if (ocrDelRes.error) {
    return NextResponse.json({ error: ocrDelRes.error.message }, { status: 500 });
  }

  const { error: delErr } = await admin
    .from("prescriptions")
    .delete()
    .eq("id", id);

  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    org_id: rx.org_id,
    actor_user_id: user.id,
    actor_role: "patient",
    action: "PRESCRIPTION_DELETED",
    target_type: "prescription",
    target_id: id,
    outcome: "allowed",
  });

  return NextResponse.json({ deleted: true, id });
}
