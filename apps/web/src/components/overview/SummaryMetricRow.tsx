import { Calendar, Clock, FilePenLine } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatTimeInZone } from "@/lib/format";
import type {
  OverviewAppointment,
  OverviewPendingReview,
  OverviewReminder,
} from "@/lib/overview/types";

export interface SummaryMetricRowProps {
  reminders: OverviewReminder[];
  pendingReviews: OverviewPendingReview[];
  nextAppointment: OverviewAppointment | null;
  timeZone: string;
  onReviewClick: () => void;
  onScheduleClick: () => void;
  onAppointmentClick: () => void;
}

/**
 * Compact 3-column summary strip matching the Stitch Patient Overview layout.
 * Fixes the Stitch preview mismatch by deriving reminder & review counts directly from data.
 */
export function SummaryMetricRow({
  reminders,
  pendingReviews,
  nextAppointment,
  timeZone,
  onReviewClick,
  onScheduleClick,
  onAppointmentClick,
}: SummaryMetricRowProps) {
  const nextReminder = reminders[0] ?? null;
  const reviewCount = pendingReviews.length;
  const primaryReview = pendingReviews[0] ?? null;

  return (
    <section aria-label="Today summary" className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {/* Today's schedule */}
      <button
        type="button"
        onClick={onScheduleClick}
        className="w-full rounded-[14px] border border-outline bg-surface-card p-4 text-left shadow-card transition-colors duration-150 hover:border-outline-strong hover:bg-surface/40"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-[12px] font-semibold uppercase leading-4 tracking-[0.04em] text-on-surface-muted">
              Today’s schedule
            </p>
            <p className="tabular-nums text-[18px] font-semibold leading-[26px] tracking-[-0.01em] text-on-surface">
              {reminders.length} {reminders.length === 1 ? "reminder" : "reminders"} today
            </p>
            <p className="truncate tabular-nums text-[14px] leading-[20px] text-on-surface-muted">
              {nextReminder
                ? `Next ${formatTimeInZone(nextReminder.scheduledAtIso, timeZone)} · ${nextReminder.medicationLabel}`
                : "No reminders scheduled today"}
            </p>
          </div>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-accent-mint text-primary">
            <Clock aria-hidden="true" className="h-4 w-4" />
          </span>
        </div>
      </button>

      {/* Prescription review */}
      <button
        type="button"
        onClick={onReviewClick}
        disabled={reviewCount === 0}
        className={cn(
          "w-full rounded-[14px] border bg-surface-card p-4 text-left shadow-card transition-colors duration-150 disabled:cursor-default",
          reviewCount > 0
            ? "border-warning-outline hover:bg-warning-container/30"
            : "border-outline",
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p
              className={cn(
                "text-[12px] font-semibold uppercase leading-4 tracking-[0.04em]",
                reviewCount > 0 ? "text-warning" : "text-on-surface-muted",
              )}
            >
              Prescription review
            </p>
            <p className="tabular-nums text-[18px] font-semibold leading-[26px] tracking-[-0.01em] text-on-surface">
              {reviewCount === 0
                ? "All caught up"
                : `${reviewCount} ${reviewCount === 1 ? "prescription" : "prescriptions"} to review`}
            </p>
            <p className="truncate tabular-nums text-[14px] leading-[20px] text-on-surface-muted">
              {primaryReview
                ? `${primaryReview.referenceCode} · Uncertain ${primaryReview.flaggedField.toLowerCase()}`
                : "No unreviewed scans"}
            </p>
          </div>
          <span
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px]",
              reviewCount > 0
                ? "bg-warning-container text-warning"
                : "bg-surface-muted text-on-surface-muted",
            )}
          >
            <FilePenLine aria-hidden="true" className="h-4 w-4" />
          </span>
        </div>
      </button>

      {/* Appointment details */}
      <button
        type="button"
        onClick={onAppointmentClick}
        className="w-full rounded-[14px] border border-outline bg-surface-card p-4 text-left shadow-card transition-colors duration-150 hover:border-outline-strong hover:bg-surface/40"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-[12px] font-semibold uppercase leading-4 tracking-[0.04em] text-on-surface-muted">
              Appointment details
            </p>
            <p className="tabular-nums text-[18px] font-semibold leading-[26px] tracking-[-0.01em] text-on-surface">
              {nextAppointment ? nextAppointment.dateTimeLabel : "No upcoming visit"}
            </p>
            <p className="truncate text-[14px] leading-[20px] text-on-surface-muted">
              {nextAppointment
                ? `${nextAppointment.clinicianName} · ${nextAppointment.clinicName}`
                : "No appointments booked"}
            </p>
          </div>
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-surface-muted text-on-surface">
            <Calendar aria-hidden="true" className="h-4 w-4" />
          </span>
        </div>
      </button>
    </section>
  );
}
