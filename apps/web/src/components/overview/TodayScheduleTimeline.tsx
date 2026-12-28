import { Bell, Check, CheckCircle2, Clock } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatShortZoneName, formatTimeInZone } from "@/lib/format";
import type { OverviewReminder } from "@/lib/overview/types";

export interface TodayScheduleTimelineProps {
  reminders: OverviewReminder[];
  timeZone: string;
  asOfIso: string;
  takenMap: Record<string, string>;
  onToggleTaken: (reminder: OverviewReminder) => void;
  onOpenReminder: (reminder: OverviewReminder) => void;
  onOpenAllReminders: () => void;
}

/**
 * Vertical medication reminder timeline matching Stitch Patient Overview.
 * Keeps immutable notification delivery state strictly separate from optional
 * user-confirmed intake ("Mark as taken").
 */
export function TodayScheduleTimeline({
  reminders,
  timeZone,
  asOfIso,
  takenMap,
  onToggleTaken,
  onOpenReminder,
  onOpenAllReminders,
}: TodayScheduleTimelineProps) {
  const shortZone = formatShortZoneName(asOfIso, timeZone);

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start justify-between gap-4 border-b border-outline px-5 py-4">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-[15px] font-semibold leading-[22px] text-on-surface">
            Today’s schedule
          </h2>
          <p className="text-[13px] leading-[18px] text-on-surface-muted">
            {timeZone} ({shortZone}) · Delivery is tracked separately from taken confirmations
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAllReminders}
          className="shrink-0 whitespace-nowrap rounded-[6px] px-1 py-0.5 text-[13px] font-medium text-primary hover:underline underline-offset-4"
        >
          All reminders
        </button>
      </div>

      {reminders.length === 0 ? (
        <div className="px-5 py-8 text-center text-[14px] text-on-surface-muted">
          No medication reminders are scheduled for today.
        </div>
      ) : (
        <div className="relative px-4 py-4 sm:px-5">
          {/* Vertical rail on desktop */}
          <div
            aria-hidden="true"
            className="absolute bottom-8 left-[118px] top-8 hidden w-px bg-outline sm:block"
          />

          <ul className="space-y-3">
            {reminders.map((rem) => {
              const timeLabel = formatTimeInZone(rem.scheduledAtIso, timeZone);
              const takenAt = takenMap[rem.id] ?? rem.takenAtLabel;
              const isTaken = Boolean(takenAt);
              const isDelivered = rem.deliveryState === "delivered";

              return (
                <li
                  key={rem.id}
                  className={cn(
                    "relative rounded-[10px] border border-outline p-3.5 transition-colors duration-150 sm:p-4",
                    isDelivered && !isTaken ? "bg-surface/60" : "bg-surface-card",
                  )}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                      {/* Time column */}
                      <div className="hidden w-[72px] shrink-0 pt-0.5 text-right sm:block">
                        <span className="tabular-nums whitespace-nowrap text-[13px] font-semibold leading-[18px] text-on-surface">
                          {timeLabel}
                        </span>
                      </div>

                      {/* Timeline node dot */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "relative z-10 mt-1.5 hidden h-2.5 w-2.5 shrink-0 rounded-full border-2 bg-surface-card sm:inline-block",
                          isTaken || isDelivered
                            ? "border-primary"
                            : "border-outline-strong",
                        )}
                      />

                      {/* Details */}
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 sm:block">
                          <button
                            type="button"
                            onClick={() => onOpenReminder(rem)}
                            className="text-left text-[15px] font-semibold leading-[22px] text-on-surface hover:text-primary"
                          >
                            {rem.medicationLabel}
                          </button>
                          <span className="tabular-nums text-[12px] font-semibold text-on-surface-muted sm:hidden">
                            {timeLabel}
                          </span>
                        </div>

                        <p className="text-[13px] leading-[18px] text-on-surface-muted">
                          {rem.directionsSummary}
                        </p>

                        {/* Delivery status badge (separate from intake log) */}
                        {isTaken ? (
                          <span className="inline-flex items-center gap-1 rounded-[6px] border border-outline bg-accent-mint px-2 py-0.5 text-[12px] font-medium text-on-accent-mint">
                            <CheckCircle2
                              aria-hidden="true"
                              className="h-3.5 w-3.5 shrink-0 text-primary"
                            />
                            <span className="tabular-nums">
                              Taken at {takenAt} · User-confirmed
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-[6px] border border-outline bg-surface-card px-2 py-0.5 text-[12px] font-medium text-on-surface-muted">
                            {isDelivered ? (
                              <Bell aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>
                              {isDelivered
                                ? "Delivered · Not yet recorded"
                                : "Scheduled"}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Optional patient intake confirmation */}
                    <Button
                      size="sm"
                      variant={isTaken ? "secondary" : isDelivered ? "primary" : "secondary"}
                      aria-pressed={isTaken}
                      onClick={() => onToggleTaken(rem)}
                      className={cn(
                        "w-full sm:w-auto",
                        isTaken && "border-primary bg-accent-mint text-on-accent-mint hover:bg-accent-mint/80",
                      )}
                    >
                      <Check aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{isTaken ? "Taken" : "Mark as taken"}</span>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
