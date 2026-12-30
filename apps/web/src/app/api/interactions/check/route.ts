import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface CheckResult {
  enabled: boolean;
  isDemo?: boolean;
  status: "potential_interaction_found" | "no_match_in_dataset" | "unable_to_check";
  datasetVersion?: string;
  reviewedAt?: string | null;
  coverageComplete?: boolean;
  unmappedIngredients?: string[];
  message?: string;
  matches?: Array<{
    ingredient_a_id: string;
    ingredient_b_id: string;
    severity: string;
    summary: string;
  }>;
  reason?: string;
}

/**
 * Evaluates confirmed ingredients ONLY against versioned interaction rules.
 * - Live warnings ship OFF by default (`INTERACTION_WARNINGS_ENABLED !== "true"`).
 * - Synthetic rules sit behind `INTERACTION_DEMO_MODE === "true"`.
 * - Always distinguishes: "potential_interaction_found", "no_match_in_dataset", "unable_to_check".
 * - Every evaluated result is persisted to `interaction_checks` for the overview.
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

  const url = new URL(request.url);
  const patientId = url.searchParams.get("patientId");
  if (!patientId) {
    return NextResponse.json({ error: "Missing patientId" }, { status: 400 });
  }

  const { data: patientRow } = await supabase
    .from("patient_profiles")
    .select("id, home_org_id")
    .eq("id", patientId)
    .maybeSingle();

  if (!patientRow?.home_org_id) {
    return NextResponse.json({ error: "Forbidden or not found" }, { status: 403 });
  }

  // Evaluate clinician-verified AND patient-confirmed medications so the
  // check agrees with patient self-verification / self-activated reminders.
  const { data: meds, error: medsErr } = await supabase
    .from("medications")
    .select("id, medication_name, catalog_drug_id, verification_state, source_type")
    .eq("patient_id", patientId)
    .eq("is_active", true)
    .not("prescription_id", "is", null)
    .or(
      "verification_state.eq.clinician_verified,and(verification_state.eq.unverified,source_type.eq.patient_reported)",
    );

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

  let confirmedIngredientIds: string[] = [];
  let ruleSetId: string | null = null;
  let result: CheckResult;

  if (unmapped.length > 0 || catalogIds.length === 0) {
    result = {
      enabled: true,
      isDemo: demoMode,
      status: "unable_to_check",
      coverageComplete: false,
      unmappedIngredients: unmapped,
      message:
        catalogIds.length === 0
          ? "No confirmed mapped medications available to evaluate."
          : "Incomplete ingredient coverage; unable to verify all active medications.",
    };
  } else {
    const { data: maps } = await supabase
      .from("drug_ingredient_map")
      .select("ingredient_id")
      .in("drug_id", catalogIds);

    confirmedIngredientIds = Array.from(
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
      result = {
        enabled: true,
        isDemo: demoMode,
        status: "unable_to_check",
        coverageComplete: false,
        unmappedIngredients: [],
        message: "No reviewed interaction rule set available.",
      };
    } else {
      ruleSetId = ruleSet.id;
      const { data: rules } = await supabase
        .from("interaction_rules")
        .select("ingredient_a_id, ingredient_b_id, severity, summary")
        .eq("rule_set_id", ruleSet.id);

      const idSet = new Set(confirmedIngredientIds);
      const matches = (rules ?? []).filter(
        (r) => idSet.has(r.ingredient_a_id) && idSet.has(r.ingredient_b_id),
      );

      if (matches.length > 0) {
        result = {
          enabled: true,
          isDemo: ruleSet.is_demo,
          datasetVersion: ruleSet.version,
          reviewedAt: ruleSet.reviewed_at,
          status: "potential_interaction_found",
          coverageComplete: true,
          unmappedIngredients: [],
          matches,
        };
      } else {
        result = {
          enabled: true,
          isDemo: ruleSet.is_demo,
          datasetVersion: ruleSet.version,
          reviewedAt: ruleSet.reviewed_at,
          status: "no_match_in_dataset",
          coverageComplete: true,
          unmappedIngredients: [],
          matches: [],
        };
      }
    }
  }

  const summary =
    result.status === "potential_interaction_found"
      ? `${result.matches?.length ?? 0} potential interaction(s) found in ${
          result.datasetVersion ?? "reviewed rule set"
        }.`
      : result.message ?? "No interaction match found in reviewed dataset.";

  await admin.from("interaction_checks").insert({
    patient_id: patientRow.id,
    org_id: patientRow.home_org_id,
    rule_set_id: ruleSetId,
    status: result.status,
    confirmed_ingredient_ids: confirmedIngredientIds,
    unmapped_ingredients: result.unmappedIngredients ?? [],
    coverage_complete: Boolean(result.coverageComplete),
    is_demo: result.isDemo ?? demoMode,
    summary,
  });

  return NextResponse.json(result);
}
