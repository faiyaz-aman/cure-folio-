import { ArrowRight } from "lucide-react";
import { AlertBanner, Button, Card, StatusBadge } from "@/components/ui";
import type {
  OverviewInteractionAlert,
  OverviewPendingReview,
} from "@/lib/overview/types";

export interface AttentionPanelProps {
  pendingReviews: OverviewPendingReview[];
  interactionAlert: OverviewInteractionAlert | null;
  onOpenReview: (review: OverviewPendingReview) => void;
  onOpenInteractionAlert: (alert: OverviewInteractionAlert) => void;
}

/**
 * Right-column "Needs your attention" panel on desktop, and priority top panel on mobile.
 * Preserves clinician-review separation and demo-mode interaction alert labeling.
 */
export function AttentionPanel({
  pendingReviews,
  interactionAlert,
  onOpenReview,
  onOpenInteractionAlert,
}: AttentionPanelProps) {
  const itemCount = pendingReviews.length + (interactionAlert ? 1 : 0);

  return (
    <section aria-labelledby="heading-attention" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="heading-attention"
          className="text-[15px] font-semibold leading-[22px] text-on-surface"
        >
          Needs your attention
        </h2>
        <span className="tabular-nums text-[12px] font-medium text-on-surface-muted">
          {itemCount} {itemCount === 1 ? "item" : "items"}
        </span>
      </div>

      {itemCount === 0 ? (
        <Card className="p-5 text-center text-[14px] text-on-surface-muted">
          No pending reviews or alerts right now.
        </Card>
      ) : (
        <div className="space-y-4">
          {pendingReviews.map((review) => (
            <Card key={review.id} className="space-y-4 p-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="warning" label="Needs review" role="status" />
                  <span className="text-[12px] font-medium text-on-surface-muted">
                    {review.scanTypeLabel}
                  </span>
                </div>

                <h3 className="text-[15px] font-semibold leading-[22px] text-on-surface">
                  {review.referenceCode} · {review.medicationSummary}
                </h3>

                <p className="text-[14px] leading-[20px] text-on-surface-muted">
                  Uncertain field:{" "}
                  <strong className="font-semibold text-on-surface">
                    {review.flaggedField}
                  </strong>
                  . Review against the original image. Only an authorized clinician can activate reminders.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-3">
                <span className="tabular-nums text-[12px] font-medium text-on-surface-muted">
                  Uploaded {review.uploadedAtLabel}
                </span>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenReview(review)}
                >
                  <span>Review extraction</span>
                  <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}

          {interactionAlert && (
            <AlertBanner
              tone="warning"
              title={
                interactionAlert.isDemo
                  ? `${interactionAlert.title} (Demo)`
                  : interactionAlert.title
              }
              description={`${interactionAlert.medicationsSummary} — ${interactionAlert.description}`}
              meta={`${interactionAlert.datasetVersion} · Checked ${interactionAlert.reviewedDateLabel}`}
              action={
                <Button
                  size="sm"
                  variant="warning"
                  onClick={() => onOpenInteractionAlert(interactionAlert)}
                >
                  View alert
                </Button>
              }
            />
          )}
        </div>
      )}
    </section>
  );
}
