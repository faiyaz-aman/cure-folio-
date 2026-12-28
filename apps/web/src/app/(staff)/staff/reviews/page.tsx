"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ReviewQueueTable } from "@/components/staff/ReviewQueueTable";
import { Button, PreviewStrip, SkeletonRow, StatePanel } from "@/components/ui";
import { SYNTHETIC_PRESCRIPTIONS } from "@/lib/portal/synthetic-data";
import type { PortalPreviewMode, PrescriptionListItem } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export default function StaffReviewsPage() {
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const supabaseReady = isSupabaseEnvConfigured();

  const query = useQuery<PrescriptionListItem[]>({
    queryKey: ["staff-review-queue", mode, supabaseReady],
    queryFn: async () => {
      if (!supabaseReady || mode !== "synthetic") {
        return SYNTHETIC_PRESCRIPTIONS;
      }
      const res = await fetch("/api/prescriptions", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to load review queue.");
      }
      const json = (await res.json()) as {
        prescriptions: Array<{
          id: string;
          reference_code: string | null;
          scan_type: string | null;
          status: PrescriptionListItem["status"];
          source_type: PrescriptionListItem["sourceType"];
          verification_state: PrescriptionListItem["verificationState"];
          created_at: string;
        }>;
      };
      return (json.prescriptions ?? []).map((p) => ({
        id: p.id,
        referenceCode: p.reference_code ?? `Rx ${p.id.slice(0, 6)}`,
        patientName: "Authorized patient",
        medicationSummary: "Scanned prescription",
        scanType: p.scan_type === "handwritten" ? "Handwritten" : "Printed",
        status: p.status,
        flaggedCount: p.status === "needs_review" ? 1 : 0,
        uploadedAtLabel: new Date(p.created_at).toLocaleDateString("en-US", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        sourceType: p.source_type,
        verificationState: p.verification_state,
        orgName: "Clinic",
      }));
    },
  });

  const rows = query.data ?? [];

  return (
      <div className="space-y-6">
        <PreviewStrip mode={mode} onModeChange={setMode} />

        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
            Review queue
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Authorized clinical reviewers inspect original scans alongside extracted fields before activating any medication for reminders.
          </p>
        </div>

        {mode === "loading" ? (
          <div className="space-y-3" aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : mode === "error" ? (
          <StatePanel
            variant="error"
            title="Could not load review queue"
            description="Retry once connected."
            action={
              <Button variant="secondary" size="sm" onClick={() => setMode("synthetic")}>
                Retry
              </Button>
            }
          />
        ) : mode === "empty" ? (
          <StatePanel
            variant="empty"
            title="Queue is clear"
            description="No scanned prescriptions are awaiting clinician review."
          />
        ) : (
          <ReviewQueueTable rows={rows} />
        )}
      </div>
  );
}
