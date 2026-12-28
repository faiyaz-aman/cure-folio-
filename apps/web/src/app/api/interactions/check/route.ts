import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Evaluates confirmed ingredients ONLY against versioned interaction rules.
 * - Live warnings ship OFF by default (`INTERACTION_WARNINGS_ENABLED !== "true"`).
 * - Synthetic rules sit behind `INTERACTION_DEMO_MODE === "true"`.
 * - Always distinguishes: "potential_interaction_found", "no_match_in_dataset", "unable_to_check".
 */
export async function GET(request: Request) {
  const warningsEnabled = process.env.INTERACTION_WARNINGS_ENABLED === "true";
  const demoMode = process.env.INTERACTION_DEMO_MODE === "true";

  if (!warningsEnabled && !demoMode) {
    return NextResponse.json({
      enabled: false,
      status: "unable_to_check",
      reason: "Live interaction warnings ship off by default.",
    });
  }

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

  const url = new URL(request.url);
  const patientId = url.searchParams.get("patientId");
  if (!patientId) {
    return NextResponse.json({ error: "Missing patientId" }, { status: 400 });
  }

  // Only check clinician-verified medications (RLS denies schedulers & cross-org access)
  const { data: meds, error: medsErr } = await supabase
    .from("medications")
    .select("id, medication_name, catalog_drug_id, verification_state")
    .eq("patient_id", patientId)
    .eq("is_active", true)
    .eq("verification_state", "clinician_verified");

  if (medsErr) {
    return NextResponse.json({ error: medsErr.message }, { status: 403 });
  }

  const activeMeds = meds ?? [];
  const unmapped: string[] = [];
  const catalogIds: string[] = [];

  for (const m of activeMeds) {
    if (!m.catalog_drug_id) {
      unmapped.push(m.medication_name ?? "Unnamed medication");
    } else {
      catalogIds.push(m.catalog_drug_id);
    }
  }

  if (unmapped.length > 0 || catalogIds.length === 0) {
    return NextResponse.json({
      enabled: true,
      isDemo: demoMode,
      status: "unable_to_check",
      coverageComplete: false,
      unmappedIngredients: unmapped,
      message:
        catalogIds.length === 0
          ? "No confirmed mapped medications available to evaluate."
          : "Incomplete ingredient coverage; unable to verify all active medications.",
    });
  }

  const { data: maps } = await supabase
    .from("drug_ingredient_map")
    .select("ingredient_id")
    .in("drug_id", catalogIds);

  const ingredientIds = Array.from(
    new Set((maps ?? []).map((r) => r.ingredient_id as string)),
  ).sort();

  const { data: ruleSet } = await supabase
    .from("interaction_rule_sets")
    .select("id, version, is_demo, reviewed_at")
    .eq("review_status", "reviewed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!ruleSet) {
    return NextResponse.json({
      enabled: true,
      isDemo: demoMode,
      status: "unable_to_check",
      coverageComplete: false,
      unmappedIngredients: [],
      message: "No reviewed interaction rule set available.",
    });
  }

  const { data: rules } = await supabase
    .from("interaction_rules")
    .select("ingredient_a_id, ingredient_b_id, severity, summary")
    .eq("rule_set_id", ruleSet.id);

  const idSet = new Set(ingredientIds);
  const matches = (rules ?? []).filter(
    (r) => idSet.has(r.ingredient_a_id) && idSet.has(r.ingredient_b_id),
  );

  if (matches.length > 0) {
    return NextResponse.json({
      enabled: true,
      isDemo: ruleSet.is_demo,
      datasetVersion: ruleSet.version,
      reviewedAt: ruleSet.reviewed_at,
      status: "potential_interaction_found",
      coverageComplete: true,
      unmappedIngredients: [],
      matches,
    });
  }

  return NextResponse.json({
    enabled: true,
    isDemo: ruleSet.is_demo,
    datasetVersion: ruleSet.version,
    reviewedAt: ruleSet.reviewed_at,
    status: "no_match_in_dataset",
    coverageComplete: true,
    unmappedIngredients: [],
    matches: [],
  });
}
