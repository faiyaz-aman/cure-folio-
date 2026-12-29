"use client";

import {
  Clock,
  ScanLine,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  LiveRegion,
  PreviewStrip,
  SkeletonRow,
  StatePanel,
  StatusBadge,
} from "@/components/ui";
import { formatDateInZone, formatTimeInZone } from "@/lib/format";
import type {
  OverviewInteractionAlert,
  OverviewPreviewMode,
  OverviewReminder,
} from "@/lib/overview/types";
import {
  isSupabaseConfigured,
  usePatientOverview,
} from "@/lib/overview/usePatientOverview";
import { AttentionPanel } from "./AttentionPanel";
import { HealthOverviewCard } from "./HealthOverviewCard";
import { RecentRecordsList } from "./RecentRecordsList";
import { SummaryMetricRow } from "./SummaryMetricRow";
import { TodayScheduleTimeline } from "./TodayScheduleTimeline";

type ActiveModal =
  | { kind: "alert"; alert: OverviewInteractionAlert }
  | { kind: "reminder"; reminder: OverviewReminder }
  | null;

export function PatientOverviewView() {
  const router = useRouter();
  const [previewMode, setPreviewMode] =
    useState<OverviewPreviewMode>("synthetic");
  const [takenMap, setTakenMap] = useState<Record<string, string>>({});
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [announcement, setAnnouncement] = useState("");
  const scheduleSectionRef = useRef<HTMLDivElement>(null);

  const supabaseReady = isSupabaseConfigured();
  const query = usePatientOverview(previewMode);
  const data = query.data;

  const isEmpty =
    data &&
    data.reminders.length === 0 &&
    data.pendingReviews.length === 0 &&
    !data.nextAppointment &&
    !data.interactionAlert &&
    data.recentRecords.length === 0;

  const handleToggleTaken = (reminder: OverviewReminder) => {
    const isCurrentlyTaken = Boolean(takenMap[reminder.id] ?? reminder.takenAtLabel);
    const prevValue = takenMap[reminder.id];

    // Optimistic UI update — instant response
    setTakenMap((prev) => {
      const next = { ...prev };
      if (isCurrentlyTaken) {
        delete next[reminder.id];
        setAnnouncement(`${reminder.medicationLabel} marked not yet recorded.`);
      } else {
        const timeStr = formatTimeInZone(new Date(), data?.timeZone ?? "UTC");
        next[reminder.id] = timeStr;
        setAnnouncement(
          `${reminder.medicationLabel} marked as taken (user-confirmed) at ${timeStr}.`,
        );
      }
      return next;
    });

    if (!isCurrentlyTaken && supabaseReady && !reminder.id.startsWith("syn-")) {
      void fetch("/api/patient/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reminderInstanceId: reminder.id }),
      })
        .then((res) => {
          if (!res.ok) throw new Error("Failed");
        })
        .catch(() => {
          // Roll back if persistence fails
          setTakenMap((prev) => {
            const next = { ...prev };
            if (prevValue !== undefined) {
              next[reminder.id] = prevValue;
            } else {
              delete next[reminder.id];
            }
            return next;
          });
          setAnnouncement(`Could not save intake for ${reminder.medicationLabel}.`);
        });
    }
  };

  const scrollToSchedule = () => {
    scheduleSectionRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const nextReminder = data?.reminders[0] ?? null;

  return (
    <>
      <LiveRegion message={announcement} />

      <div className="space-y-6">
        {!supabaseReady && (
          <PreviewStrip
            mode={previewMode}
            onModeChange={(m) => {
              setPreviewMode(m);
              setAnnouncement(`Switched overview state to ${m}.`);
            }}
          />
        )}

        {/* Dashboard Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[24px] font-semibold leading-[30px] tracking-[-0.02em] text-on-surface sm:text-[20px] sm:leading-[28px]">
                {data && !isEmpty
                  ? `Good morning, ${data.patientFirstName}`
                  : "Today"}
              </h1>

              {data && (
                <span className="tabular-nums rounded-[6px] border border-outline bg-surface-card px-2 py-0.5 text-[12px] font-medium text-on-surface-muted">
                  {formatDateInZone(data.asOfIso, data.timeZone)}
                </span>
              )}

              {data && nextReminder && (
                <span className="inline-flex items-center gap-1 rounded-[6px] border border-outline bg-accent-mint px-2 py-0.5 text-[12px] font-semibold text-primary">
                  <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="tabular-nums">
                    Next:{" "}
                    {formatTimeInZone(nextReminder.scheduledAtIso, data.timeZone)}
                  </span>
                </span>
              )}
            </div>

            <p className="text-[14px] leading-[20px] text-on-surface-muted">
              Here’s what’s coming up and what needs your attention.
            </p>
          </div>

          <Button
            variant="primary"
            className="w-full sm:w-auto"
            onClick={() => router.push("/patient/prescriptions/new" as Route)}
          >
            <ScanLine aria-hidden="true" className="h-4 w-4" />
            <span>Scan prescription</span>
          </Button>
        </div>

        {/* Main Content States */}
        {query.isPending ? (
          <div
            aria-busy="true"
            aria-label="Loading patient overview"
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <SkeletonRow className="h-24" />
              <SkeletonRow className="h-24" />
              <SkeletonRow className="h-24" />
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-7">
                <SkeletonRow className="h-20" />
                <SkeletonRow className="h-20" />
                <SkeletonRow className="h-20" />
              </div>
              <div className="space-y-3 lg:col-span-5">
                <SkeletonRow className="h-36" />
                <SkeletonRow className="h-32" />
              </div>
            </div>
          </div>
        ) : query.isError ? (
          <StatePanel
            variant="error"
            title="Could not load your overview"
            description={
              query.error instanceof Error
                ? query.error.message
                : "An unexpected error occurred while loading records."
            }
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPreviewMode("synthetic")}
              >
                Retry
              </Button>
            }
          />
        ) : isEmpty || !data ? (
          <StatePanel
            variant="empty"
            title="Add your first prescription"
            description="Upload a JPEG or PNG photo of a printed or handwritten prescription. Carefolio preserves the original image alongside extracted fields so ambiguous details can be reviewed before saving."
            action={
              <Button
                variant="primary"
                onClick={() => router.push("/patient/prescriptions/new" as Route)}
              >
                <ScanLine aria-hidden="true" className="h-4 w-4" />
                <span>Scan prescription</span>
              </Button>
            }
          />
        ) : (
          <div className="space-y-6">
            <SummaryMetricRow
              reminders={data.reminders}
              pendingReviews={data.pendingReviews}
              nextAppointment={data.nextAppointment}
              timeZone={data.timeZone}
              onScheduleClick={scrollToSchedule}
              onReviewClick={() =>
                router.push("/patient/prescriptions/rx-4092/review" as Route)
              }
              onAppointmentClick={() =>
                router.push("/patient/appointments" as Route)
              }
            />

            <HealthOverviewCard previewMode={previewMode} />

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div
                ref={scheduleSectionRef}
                className="order-2 lg:order-1 lg:col-span-7"
              >
                <TodayScheduleTimeline
                  reminders={data.reminders}
                  timeZone={data.timeZone}
                  asOfIso={data.asOfIso}
                  takenMap={takenMap}
                  onToggleTaken={handleToggleTaken}
                  onOpenReminder={(reminder) =>
                    setActiveModal({ kind: "reminder", reminder })
                  }
                  onOpenAllReminders={() =>
                    router.push("/patient/reminders" as Route)
                  }
                />
              </div>

              <div className="order-1 lg:order-2 lg:col-span-5">
                <AttentionPanel
                  pendingReviews={data.pendingReviews}
                  interactionAlert={data.interactionAlert}
                  onOpenReview={() =>
                    router.push("/patient/prescriptions/rx-4092/review" as Route)
                  }
                  onOpenInteractionAlert={() =>
                    router.push("/patient/interactions" as Route)
                  }
                />
              </div>
            </div>

            <RecentRecordsList
              records={data.recentRecords}
              onOpenTimeline={() => router.push("/patient/timeline" as Route)}
            />
          </div>
        )}
      </div>

      <Dialog
        open={activeModal !== null}
        onOpenChange={(open) => {
          if (!open) setActiveModal(null);
        }}
      >
        {activeModal?.kind === "reminder" && (
          <DialogContent
            title="Reminder details"
            description="Notification delivery is tracked separately from optional user-confirmed intake."
          >
            <div className="space-y-4">
              <div className="space-y-1">
                <p className="text-[15px] font-semibold text-on-surface">
                  {activeModal.reminder.medicationLabel}
                </p>
                <p className="text-[13px] text-on-surface-muted">
                  {activeModal.reminder.directionsSummary}
                </p>
                <div className="pt-2">
                  <StatusBadge
                    tone={
                      activeModal.reminder.deliveryState === "delivered"
                        ? "info"
                        : "neutral"
                    }
                    label={
                      activeModal.reminder.deliveryState === "delivered"
                        ? "Delivery logged"
                        : "Scheduled"
                    }
                  />
                </div>
              </div>
              <p className="text-[12px] leading-4 text-on-surface-muted">
                Lock-screen push notifications use generic text only (never medication names or doses).
              </p>
              <div className="flex justify-end">
                <DialogClose asChild>
                  <Button variant="primary">Done</Button>
                </DialogClose>
              </div>
            </div>
          </DialogContent>
        )}

        {activeModal?.kind === "alert" && (
          <DialogContent title="Interaction reference (Demo mode)">
            <p className="text-[13px] text-on-surface-muted">
              {activeModal.alert.description}
            </p>
            <div className="mt-4 flex justify-end">
              <DialogClose asChild>
                <Button variant="primary">Done</Button>
              </DialogClose>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
