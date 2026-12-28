"use client";

import { Lock, LockOpen } from "lucide-react";
import { useState } from "react";
import { AlertBanner, Button, Card, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AppointmentRow } from "@/lib/portal/types";

const DAYS: AppointmentRow["dayKey"][] = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const SLOTS: AppointmentRow["timeSlot"][] = ["09:00", "10:30", "14:00"];

export interface ClinicScheduleViewProps {
  appointments: AppointmentRow[];
  roleView: "clinician" | "scheduler";
  onChanged?: () => void;
}

/**
 * Clinic Weekly Schedule matching Stitch calendar + detail drawer.
 * CRITICAL PRIVACY GUARD: When roleView === "scheduler", clinicalSummary and
 * lastVerifiedLabel are NEVER rendered (Phase 3 RLS enforces this in Postgres too).
 */
export function ClinicScheduleView({
  appointments,
  roleView,
  onChanged,
}: ClinicScheduleViewProps) {
  const [selected, setSelected] = useState<AppointmentRow | null>(
    appointments[3] ?? appointments[0] ?? null,
  );
  const [pendingSlot, setPendingSlot] = useState<{
    day: AppointmentRow["dayKey"];
    slot: AppointmentRow["timeSlot"];
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const findAppt = (
    day: AppointmentRow["dayKey"],
    slot: AppointmentRow["timeSlot"],
  ) => appointments.find((a) => a.dayKey === day && a.timeSlot === slot);

  return (
    <div className="space-y-4">
      {notice && (
        <AlertBanner tone="info" title="Schedule action (preview)" description={notice} />
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: Weekly Hairline Grid (Desktop) / Agenda List (Mobile) */}
        <Card className="overflow-hidden lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline px-5 py-3.5">
            <div>
              <h2 className="text-[15px] font-semibold text-on-surface">
                Schedule · Dr. Maya Patel
              </h2>
              <p className="text-[12px] text-on-surface-muted">
                Linden Community Clinic · Double-booking prevented by PostgreSQL exclusion constraint (Phase 3)
              </p>
            </div>
            <StatusBadge
              tone={roleView === "scheduler" ? "neutral" : "verified"}
              label={
                roleView === "scheduler"
                  ? "Booking fields only"
                  : "Authorized clinical view"
              }
            />
          </div>

          {/* Desktop Grid */}
          <div className="hidden p-4 md:block">
            <div className="grid grid-cols-6 border-b border-outline pb-2 text-[12px] font-semibold text-on-surface-muted">
              <span />
              {DAYS.map((d) => (
                <span key={d} className="px-1">
                  {d}
                </span>
              ))}
            </div>

            <div className="divide-y divide-outline">
              {SLOTS.map((slot) => (
                <div
                  key={slot}
                  className="grid min-h-[68px] grid-cols-6 divide-x divide-outline"
                >
                  <div className="pr-2 pt-2 text-right">
                    <span className="tabular-nums text-[12px] font-medium text-on-surface-muted">
                      {slot}
                    </span>
                  </div>

                  {DAYS.map((day) => {
                    const appt = findAppt(day, slot);
                    if (appt) {
                      const isSel = selected?.id === appt.id;
                      return (
                        <div key={day} className="p-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelected(appt);
                              setPendingSlot(null);
                            }}
                            className={cn(
                              "h-full w-full rounded-[6px] border-l-2 px-2 py-1.5 text-left transition-colors",
                              isSel
                                ? "border border-primary border-l-2 bg-accent-mint text-on-accent-mint"
                                : appt.status === "confirmed"
                                  ? "border-l-primary bg-accent-mint/60 text-on-surface hover:bg-accent-mint"
                                  : "border-l-outline-strong bg-surface-muted text-on-surface hover:bg-accent-mint/60",
                            )}
                          >
                            <p className="truncate text-[12px] font-semibold">
                              {appt.patientName}
                            </p>
                            <p className="tabular-nums text-[11px] text-on-surface-muted">
                              {appt.timeSlot}
                            </p>
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div key={day} className="p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingSlot({ day, slot });
                            setNotice(null);
                          }}
                          className="flex h-full w-full items-center justify-center rounded-[6px] border border-dashed border-transparent text-[11px] text-transparent transition-colors hover:border-primary hover:bg-accent-mint/40 hover:text-primary"
                          aria-label={`Open slot ${day} ${slot}`}
                        >
                          Open slot
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Mobile Agenda List */}
          <ul className="divide-y divide-outline md:hidden">
            {appointments.map((appt) => (
              <li key={appt.id}>
                <button
                  type="button"
                  onClick={() => setSelected(appt)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-surface-muted"
                >
                  <div>
                    <p className="text-[14px] font-semibold text-on-surface">
                      {appt.patientName}
                    </p>
                    <p className="tabular-nums text-[12px] text-on-surface-muted">
                      {appt.dateLabel} · {appt.timeRangeLabel} · {appt.roomLabel}
                    </p>
                  </div>
                  <StatusBadge
                    tone={appt.status === "confirmed" ? "verified" : "queued"}
                    label={appt.status === "confirmed" ? "Confirmed" : "Booked"}
                  />
                </button>
              </li>
            ))}
          </ul>
        </Card>

        {/* Right: Role-Gated Appointment Drawer */}
        <Card className="space-y-4 p-5 lg:col-span-4">
          {selected ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-outline pb-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-on-surface-muted">
                    Selected appointment
                  </p>
                  <h3 className="text-[16px] font-semibold text-on-surface">
                    {selected.patientName}
                  </h3>
                  <p className="tabular-nums text-[13px] text-on-surface-muted">
                    {selected.dateLabel} · {selected.timeRangeLabel}
                  </p>
                </div>
                <StatusBadge
                  tone={selected.status === "confirmed" ? "verified" : "queued"}
                  label={selected.status === "confirmed" ? "Confirmed" : "Booked"}
                />
              </div>

              <div className="space-y-1 text-[13px] text-on-surface-muted">
                <p>
                  <strong className="font-medium text-on-surface">Clinician:</strong>{" "}
                  {selected.clinicianName}
                </p>
                <p>
                  <strong className="font-medium text-on-surface">Location:</strong>{" "}
                  {selected.clinicName} · {selected.roomLabel}
                </p>
              </div>

              {/* Privacy Gate: Scheduler NEVER sees medications or scans */}
              {roleView === "scheduler" ? (
                <div className="rounded-[10px] border border-outline bg-surface-muted p-3.5 text-[13px] text-on-surface-muted">
                  <p className="flex items-center gap-1.5 font-semibold text-on-surface">
                    <Lock aria-hidden="true" className="h-3.5 w-3.5 text-on-surface-muted" />
                    <span>Clinical data hidden for scheduler</span>
                  </p>
                  <p className="mt-1 text-[12px]">
                    Schedulers see booking details only — never prescription scans or medication history (enforced in PostgreSQL RLS in Phase 3).
                  </p>
                </div>
              ) : (
                <div className="rounded-[10px] border border-outline bg-surface p-3.5 text-[13px]">
                  <p className="flex items-center gap-1.5 font-semibold text-primary">
                    <LockOpen aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Authorized clinical summary</span>
                  </p>
                  <p className="mt-1.5 text-on-surface">
                    {selected.clinicalSummary}
                  </p>
                  <p className="mt-1 text-[12px] text-on-surface-muted">
                    Last verified: {selected.lastVerifiedLabel}
                  </p>
                </div>
              )}

              <div className="space-y-2 border-t border-outline pt-3">
                {pendingSlot ? (
                  <div className="space-y-2">
                    <p className="text-[13px] text-on-surface">
                      Move to{" "}
                      <strong className="font-semibold">
                        {pendingSlot.day} at {pendingSlot.slot}
                      </strong>
                      ?
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          if (!selected.id.startsWith("appt-")) {
                            const baseDay = new Date();
                            baseDay.setUTCDate(baseDay.getUTCDate() + 1);
                            const [hh, mm] = pendingSlot.slot.split(":").map(Number);
                            baseDay.setUTCHours(hh!, mm!, 0, 0);
                            const end = new Date(baseDay.getTime() + 30 * 60_000);
                            const res = await fetch(`/api/appointments/${selected.id}`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                startsAtIso: baseDay.toISOString(),
                                endsAtIso: end.toISOString(),
                              }),
                            });
                            const json = (await res.json().catch(() => ({}))) as { error?: string };
                            if (!res.ok) {
                              setNotice(json.error ?? "Reschedule conflict.");
                            } else {
                              setNotice("Appointment rescheduled and pending reminders superseded.");
                              onChanged?.();
                            }
                          } else {
                            setNotice(
                              `Reschedule preview: ${selected.patientName} → ${pendingSlot.day} ${pendingSlot.slot}.`,
                            );
                          }
                          setPendingSlot(null);
                        }}
                      >
                        Confirm move
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setPendingSlot(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[12px] text-on-surface-muted">
                    Click any empty slot on the calendar to preview rescheduling.
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-[14px] text-on-surface-muted">
              Select an appointment to inspect booking details.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
