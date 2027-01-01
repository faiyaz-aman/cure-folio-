import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface InteractionCheckResult {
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
 * Evaluate confirmed ingredients against versioned interaction rules and
 * persist the result. Shared by the web interactions route and the WhatsApp
 * assistant. Respects the same off-by-default safety flags.
 */
export async function evaluatePatientInteractions(patient: {
  id: string;
  home_org_id: string | null;
}): Promise<InteractionCheckResult> {
  const warningsEnabled = process.env.INTERACTION_WARNINGS_ENABLED === "true";
  const demoMode = process.env.INTERACTION_DEMO_MODE === "true";

  if (!warningsEnabled && !demoMode) {
    return {
      enabled: false,
      status: "unable_to_check",
      reason: "Live interaction warnings ship off by default.",
    };
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      enabled: false,
      status: "unable_to_check",
      reason: "Supabase server environment is not configured.",
    };
  }

  if (!patient.home_org_id) {
    return {
      enabled: true,
      status: "unable_to_check",
      coverageComplete: false,
      message: "No clinic organization is assigned to this patient.",
    };
  }

  const { data: meds, error: medsErr } = await admin
    .from("medications")
    .select("id, medication_name, catalog_drug_id, verification_state, source_type")
    .eq("patient_id", patient.id)
    .eq("is_active", true)
    .not("prescription_id", "is", null)
    .or(
      "verification_state.eq.clinician_verified,and(verification_state.eq.unverified,source_type.eq.patient_reported)",
    );

  if (medsErr) {
    return {
      enabled: true,
      status: "unable_to_check",
      coverageComplete: false,
      message: "Could not load medications for interaction check.",
    };
  }

  const activeMeds = meds ?? [];
  const unmapped: string[] = [];
  const catalogIds: string[] = [];

  for (const m of activeMeds) {
    if (!m.catalog_drug_id) {
      unmapped.push((m.medication_name as string | null) ?? "Unnamed medication");
    } else {
      catalogIds.push(m.catalog_drug_id as string);
    }
  }

  let confirmedIngredientIds: string[] = [];
  let ruleSetId: string | null = null;
  let result: InteractionCheckResult;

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
    const { data: maps } = await admin
      .from("drug_ingredient_map")
      .select("ingredient_id")
      .in("drug_id", catalogIds);

    confirmedIngredientIds = Array.from(
      new Set((maps ?? []).map((r) => r.ingredient_id as string)),
    ).sort();

    const { data: ruleSet } = await admin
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
      ruleSetId = ruleSet.id as string;
      const { data: rules } = await admin
        .from("interaction_rules")
        .select("ingredient_a_id, ingredient_b_id, severity, summary")
        .eq("rule_set_id", ruleSet.id);

      const idSet = new Set(confirmedIngredientIds);
      const matches = (rules ?? [])
        .filter(
          (r) =>
            idSet.has(r.ingredient_a_id as string) &&
            idSet.has(r.ingredient_b_id as string),
        )
        .map((r) => ({
          ingredient_a_id: r.ingredient_a_id as string,
          ingredient_b_id: r.ingredient_b_id as string,
          severity: r.severity as string,
          summary: r.summary as string,
        }));

      if (matches.length > 0) {
        result = {
          enabled: true,
          isDemo: ruleSet.is_demo as boolean,
          datasetVersion: ruleSet.version as string,
          reviewedAt: (ruleSet.reviewed_at as string | null) ?? null,
          status: "potential_interaction_found",
          coverageComplete: true,
          unmappedIngredients: [],
          matches,
        };
      } else {
        result = {
          enabled: true,
          isDemo: ruleSet.is_demo as boolean,
          datasetVersion: ruleSet.version as string,
          reviewedAt: (ruleSet.reviewed_at as string | null) ?? null,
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
    patient_id: patient.id,
    org_id: patient.home_org_id,
    rule_set_id: ruleSetId,
    status: result.status,
    confirmed_ingredient_ids: confirmedIngredientIds,
    unmapped_ingredients: result.unmappedIngredients ?? [],
    coverage_complete: Boolean(result.coverageComplete),
    is_demo: result.isDemo ?? demoMode,
    summary,
  });

  return result;
}

/** Format a short WhatsApp-friendly interaction summary with disclaimer. */
export function formatInteractionSummary(result: InteractionCheckResult): string {
  if (!result.enabled) return "";
  if (result.status === "potential_interaction_found") {
    const lines = (result.matches ?? []).map(
      (m) => `• ${m.severity}: ${m.summary}`,
    );
    return `⚠️ Potential interactions found:\n${lines.join("\n")}\nThis is decision support only — confirm with your doctor or pharmacist.`;
  }
  if (result.status === "no_match_in_dataset" && result.coverageComplete) {
    return "✅ Checked interactions: no matching interactions found in the reviewed dataset. Confirm with your doctor or pharmacist before changes.";
  }
  return "ℹ️ Interaction check could not fully verify all medicines. Ask your doctor or pharmacist.";
}
