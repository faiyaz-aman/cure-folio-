"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AlertBanner, Button, Card, PreviewStrip, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_INTERACTIONS } from "@/lib/portal/synthetic-data";
import type { PortalPreviewMode } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

interface InteractionApiResponse {
  enabled: boolean;
  isDemo?: boolean;
  datasetVersion?: string;
  reviewedAt?: string;
  status: "potential_interaction_found" | "no_match_in_dataset" | "unable_to_check";
  coverageComplete?: boolean;
  unmappedIngredients?: string[];
  matches?: Array<{
    ingredient_a_id: string;
    ingredient_b_id: string;
    severity: string;
    summary: string;
  }>;
  reason?: string;
  message?: string;
}

export default function PatientInteractionsPage() {
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const [demoEnabled, setDemoEnabled] = useState(true);
  const supabaseReady = isSupabaseEnvConfigured();

  const liveQuery = useQuery<InteractionApiResponse | null>({
    queryKey: ["patient-interactions-live", supabaseReady],
    enabled: supabaseReady,
    queryFn: async () => {
      const ovRes = await fetch("/api/patient/overview", { cache: "no-store" });
      if (!ovRes.ok) return null;
      const ovJson = (await ovRes.json()) as { overview?: { patientId?: string } };
      const patientId = ovJson.overview?.patientId;
      if (!patientId) return null;

      const res = await fetch(`/api/interactions/check?patientId=${patientId}`, {
        cache: "no-store",
      });
      if (!res.ok) return null;
      return (await res.json()) as InteractionApiResponse;
    },
  });

  return (
      <div className="space-y-6">
        {!supabaseReady && (
          <PreviewStrip
            mode={mode}
            onModeChange={setMode}
            note="Live interaction warnings ship OFF by default. Toggle demo mode below to preview all 3 required result states."
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Medication safety &amp; interactions
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Checks confirmed ingredients only against a versioned rule set. Always distinguishes{" "}
              <strong className="font-semibold text-on-surface">potential interaction found</strong>,{" "}
              <strong className="font-semibold text-on-surface">no match in this dataset</strong>, and{" "}
              <strong className="font-semibold text-on-surface">unable to check</strong>.
            </p>
          </div>

          {!supabaseReady && (
            <Button
              size="sm"
              variant={demoEnabled ? "warning" : "secondary"}
              onClick={() => setDemoEnabled((prev) => !prev)}
            >
              {demoEnabled ? "Demo mode: ON" : "Demo mode: OFF (default)"}
            </Button>
          )}
        </div>

        {supabaseReady ? (
          liveQuery.isPending ? (
            <div className="space-y-3" aria-busy="true">
              <SkeletonRow />
              <SkeletonRow />
            </div>
          ) : !liveQuery.data || !liveQuery.data.enabled ? (
            <StatePanel
              variant="empty"
              title="Live interaction warnings are off by default"
              description={
                liveQuery.data?.reason ??
                "Set INTERACTION_DEMO_MODE=true on the server to evaluate confirmed medications against synthetic demo rules."
              }
            />
          ) : (
            <Card className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusBadge
                    tone={
                      liveQuery.data.status === "potential_interaction_found"
                        ? "warning"
                        : liveQuery.data.status === "unable_to_check"
                          ? "danger"
                          : "verified"
                    }
                    label={liveQuery.data.status.replaceAll("_", " ")}
                  />
                  {liveQuery.data.isDemo && (
                    <StatusBadge tone="neutral" label="DEMO RULES" />
                  )}
                </div>
                {liveQuery.data.datasetVersion && (
                  <span className="tabular-nums text-[12px] text-on-surface-muted">
                    {liveQuery.data.datasetVersion} · Reviewed {liveQuery.data.reviewedAt ?? "-"}
                  </span>
                )}
              </div>

              {liveQuery.data.status === "potential_interaction_found" &&
                (liveQuery.data.matches ?? []).map((m) => (
                  <AlertBanner
                    key={`${m.ingredient_a_id}-${m.ingredient_b_id}`}
                    tone="warning"
                    title={`${m.ingredient_a_id} + ${m.ingredient_b_id} (${m.severity})`}
                    description={m.summary}
                  />
                ))}

              {liveQuery.data.status === "no_match_in_dataset" && (
                <AlertBanner
                  tone="info"
                  title="No match in this dataset"
                  description="No rule matched your confirmed medications in the active rule set. Absence of a match is not proof that a combination is clinically safe."
                />
              )}

              {liveQuery.data.status === "unable_to_check" && (
                <AlertBanner
                  tone="danger"
                  title="Unable to check (incomplete coverage)"
                  description={
                    liveQuery.data.message ??
                    "One or more active medications could not be mapped to confirmed ingredients."
                  }
                  meta={
                    liveQuery.data.unmappedIngredients?.length
                      ? `Unmapped: ${liveQuery.data.unmappedIngredients.join(", ")}`
                      : undefined
                  }
                />
              )}
            </Card>
          )
        ) : !demoEnabled ? (
          <StatePanel
            variant="empty"
            title="Live interaction warnings are off by default"
            description="No live clinical interaction dataset is enabled in this MVP build. Enable Demo mode above to inspect the three required UI states using clearly labeled synthetic rules."
          />
        ) : mode === "error" ? (
          <StatePanel
            variant="error"
            title="Interaction check unavailable"
            description="Unable to reach the interaction checker service."
            action={
              <Button variant="secondary" size="sm" onClick={() => setMode("synthetic")}>
                Retry
              </Button>
            }
          />
        ) : mode === "empty" ? (
          <StatePanel
            variant="empty"
            title="No confirmed ingredients to check"
            description="Unverified OCR drafts are never evaluated until ingredients are confirmed."
          />
        ) : (
          <div className="space-y-4">
            {SYNTHETIC_INTERACTIONS.map((item) => {
              const tone =
                item.status === "potential_interaction_found"
                  ? "warning"
                  : item.status === "unable_to_check"
                    ? "danger"
                    : "info";

              return (
                <Card key={item.id} className="space-y-3 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge
                        tone={
                          item.status === "potential_interaction_found"
                            ? "warning"
                            : item.status === "unable_to_check"
                              ? "danger"
                              : "neutral"
                        }
                        label={item.title}
                      />
                      <StatusBadge tone="neutral" label="DEMO RULES" />
                      {!item.coverageComplete && (
                        <StatusBadge tone="warning" label="Incomplete coverage" />
                      )}
                    </div>
                    <span className="tabular-nums text-[12px] text-on-surface-muted">
                      {item.datasetVersion} · Reviewed {item.reviewedDateLabel}
                    </span>
                  </div>

                  <AlertBanner
                    tone={tone}
                    title={item.title}
                    description={item.summary}
                    meta={`Confirmed IDs: ${item.ingredientsChecked.join(", ")}${
                      item.unmappedIngredients.length > 0
                        ? ` · Unmapped: ${item.unmappedIngredients.join(", ")}`
                        : ""
                    }`}
                  />
                </Card>
              );
            })}
          </div>
        )}
      </div>
  );
}
