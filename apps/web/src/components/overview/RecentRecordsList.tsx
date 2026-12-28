import { ArrowRight, CalendarCheck2, FileText } from "lucide-react";
import { Card, StatusBadge } from "@/components/ui";
import type { OverviewRecentRecord } from "@/lib/overview/types";

export interface RecentRecordsListProps {
  records: OverviewRecentRecord[];
  onOpenTimeline: () => void;
}

/**
 * Chronological recent records list matching Stitch Patient Overview.
 * Explicitly displays source, date, author, and verification state on every entry
 * as required by docs/master-prompt.md.
 */
export function RecentRecordsList({
  records,
  onOpenTimeline,
}: RecentRecordsListProps) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-outline px-5 py-4">
        <h2 className="text-[15px] font-semibold leading-[22px] text-on-surface">
          Recent records
        </h2>
        <button
          type="button"
          onClick={onOpenTimeline}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] px-1 py-0.5 text-[13px] font-medium text-primary hover:underline underline-offset-4"
        >
          <span>View timeline</span>
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>

      {records.length === 0 ? (
        <div className="px-5 py-8 text-center text-[14px] text-on-surface-muted">
          No saved prescriptions or completed visits yet.
        </div>
      ) : (
        <ul className="divide-y divide-outline">
          {records.map((rec) => {
            const isPrescription = rec.kind === "prescription";
            const Icon = isPrescription ? FileText : CalendarCheck2;
            const badge =
              rec.verificationState === "clinician_verified"
                ? { tone: "verified" as const, label: "Clinician-verified" }
                : rec.verificationState === "patient_reported"
                  ? { tone: "patient_reported" as const, label: "Patient-reported" }
                  : { tone: "neutral" as const, label: "Completed" };

            return (
              <li
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors duration-150 hover:bg-surface/60"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={
                      isPrescription
                        ? "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-accent-mint text-primary"
                        : "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-surface-muted text-on-surface-muted"
                    }
                  >
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[14px] font-semibold leading-[20px] text-on-surface">
                      {rec.title}
                    </p>
                    <p className="text-[13px] leading-[18px] text-on-surface-muted">
                      {rec.subtitle}
                    </p>
                    <p className="text-[12px] leading-4 text-on-surface-muted">
                      Source: {rec.sourceLabel} · Author: {rec.authorLabel}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <StatusBadge tone={badge.tone} label={badge.label} />
                  <span className="tabular-nums whitespace-nowrap text-[12px] font-medium text-on-surface-muted">
                    {rec.dateLabel}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
