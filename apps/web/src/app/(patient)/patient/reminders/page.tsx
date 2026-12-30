"use client";

import { useQuery } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { AlertBanner, Button, Card, PreviewStrip, SkeletonRow, StatePanel, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { SYNTHETIC_DELIVERIES } from "@/lib/portal/synthetic-data";
import type { PortalPreviewMode, ReminderDeliveryRow } from "@/lib/portal/types";
import {
  disableWebPush,
  enableWebPush,
  isPushSupported,
  isWebPushEnabledInThisBrowser,
} from "@/lib/push/client";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export default function PatientRemindersPage() {
  const [mode, setMode] = useState<PortalPreviewMode>("synthetic");
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const supabaseReady = isSupabaseEnvConfigured();

  // Restore the real subscription state after reload/navigation and re-check
  // when the patient returns to the tab, instead of resetting the button.
  useEffect(() => {
    if (!supabaseReady || !isPushSupported()) return;
    let cancelled = false;

    const sync = async () => {
      try {
        const enabled = await isWebPushEnabledInThisBrowser();
        if (!cancelled) setPushEnabled(enabled);
      } catch {
        // ignore sync failures; the button still works on explicit click
      }
    };

    void sync();
    const onFocus = () => void sync();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [supabaseReady]);

  const handleTogglePush = async () => {
    setPushError(null);

    if (!supabaseReady) {
      setPushError("Connect Supabase to enable Web Push.");
      return;
    }

    if (!isPushSupported()) {
      setPushError("This browser does not support Web Push notifications.");
      return;
    }

    setPushBusy(true);
    try {
      if (pushEnabled) {
        await disableWebPush();
        setPushEnabled(false);
      } else {
        await enableWebPush();
        setPushEnabled(true);
      }
    } catch (err) {
      setPushError(
        err instanceof Error ? err.message : "Could not update Web Push subscription.",
      );
      // Re-sync so the UI reflects what actually happened (e.g. permission denied).
      setPushEnabled(await isWebPushEnabledInThisBrowser().catch(() => false));
    } finally {
      setPushBusy(false);
    }
  };

  const query = useQuery<ReminderDeliveryRow[]>({
    queryKey: ["patient-reminders-deliveries", mode, supabaseReady],
    refetchInterval: supabaseReady && mode === "synthetic" ? 30_000 : false,
    queryFn: async () => {
      if (!supabaseReady || mode !== "synthetic") {
        return SYNTHETIC_DELIVERIES;
      }
      const res = await fetch("/api/patient/reminders", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to load reminders.");
      }
      const json = (await res.json()) as {
        deliveries: Array<{
          id: string;
          reminder_instance_id: string;
          channel: string;
          payload_summary: string;
          delivered_at: string;
        }>;
      };
      return (json.deliveries ?? []).map((d) => ({
        id: d.id,
        medicationLabel: "Verified medication",
        scheduledAtLabel: new Date(d.delivered_at).toLocaleString("en-US"),
        channel: d.channel === "web_push" ? "Web Push (generic)" : "In-app",
        status: "delivered" as const,
        detail: d.payload_summary,
        timeZone: "UTC",
      }));
    },
  });

  const deliveries = query.data ?? [];

  return (
      <div className="space-y-6">
        <PreviewStrip mode={mode} onModeChange={setMode} />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Reminders &amp; delivery log
            </h1>
            <p className="text-[14px] text-on-surface-muted">
              Schedules are stored with your IANA time zone. The in-app reminder list is the reliable primary channel; Web Push (VAPID) is optional.
            </p>
          </div>

          <Button
            variant={pushEnabled ? "secondary" : "primary"}
            size="sm"
            onClick={handleTogglePush}
            disabled={pushBusy}
          >
            <BellRing aria-hidden="true" className="h-4 w-4" />
            <span>
              {pushBusy
                ? "Updating…"
                : pushEnabled
                  ? "Web Push: Enabled (disable)"
                  : "Enable Web Push (optional)"}
            </span>
          </Button>
        </div>

        {pushError && (
          <AlertBanner
            tone="warning"
            title="Web Push unavailable"
            description={pushError}
          />
        )}

        <AlertBanner
          tone="info"
          title="Generic lock-screen privacy"
          description='Push notifications never expose medication names or doses on the lock screen. Example payload: "You have a Carefolio reminder."'
        />

        {mode === "loading" ? (
          <div className="space-y-3" aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : mode === "error" ? (
          <StatePanel
            variant="error"
            title="Could not load reminders"
            description="Retry once the backend is connected."
            action={
              <Button variant="secondary" size="sm" onClick={() => setMode("synthetic")}>
                Retry
              </Button>
            }
          />
        ) : mode === "empty" ? (
          <StatePanel
            variant="empty"
            title="No active reminders"
            description="Only clinician-verified or patient-confirmed non-PRN medications generate fixed-time reminder schedules."
          />
        ) : (
          <Tabs defaultValue="deliveries">
            <TabsList>
              <TabsTrigger value="deliveries">Immutable delivery log</TabsTrigger>
              <TabsTrigger value="dst">Time zone &amp; DST rules</TabsTrigger>
            </TabsList>

            <TabsContent value="deliveries">
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead className="border-b border-outline bg-surface-muted">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                          Medication
                        </th>
                        <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                          Scheduled (IANA)
                        </th>
                        <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                          Channel
                        </th>
                        <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                          Status
                        </th>
                        <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-on-surface-muted">
                          Audit detail
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {deliveries.map((row) => (
                        <tr key={row.id} className="hover:bg-surface/60">
                          <td className="px-4 py-3 text-[14px] font-semibold text-on-surface">
                            {row.medicationLabel}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-[13px] text-on-surface-muted">
                            {row.scheduledAtLabel} ({row.timeZone})
                          </td>
                          <td className="px-4 py-3 text-[13px] text-on-surface-muted">
                            {row.channel}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge
                              tone={
                                row.status === "delivered"
                                  ? "verified"
                                  : row.status === "superseded"
                                    ? "warning"
                                    : row.status === "failed"
                                      ? "danger"
                                      : "queued"
                              }
                              label={
                                row.status === "delivered"
                                  ? "Delivered"
                                  : row.status === "superseded"
                                    ? "Superseded"
                                    : row.status === "failed"
                                      ? "Failed"
                                      : "Scheduled"
                              }
                            />
                          </td>
                          <td className="px-4 py-3 text-[12px] text-on-surface-muted">
                            {row.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </TabsContent>

            <TabsContent value="dst">
              <Card className="space-y-3 p-5 text-[14px] text-on-surface-muted">
                <p className="font-semibold text-on-surface">
                  DST-safe scheduling policy
                </p>
                <p>
                  Pending reminder instances are automatically marked <strong className="text-on-surface">superseded</strong> whenever a prescription or appointment changes. Duplicate sends across retries are prevented by a unique database constraint on <code className="rounded bg-surface-muted px-1 py-0.5 text-[12px]">(reminder_instance_id, channel)</code>.
                </p>
                <p>
                  Spring-forward non-existent local times shift forward to the next valid instant; fall-back ambiguous times resolve deterministically to the first occurrence (<code className="rounded bg-surface-muted px-1 py-0.5 text-[12px]">fold=0</code>).
                </p>
              </Card>
            </TabsContent>
          </Tabs>
        )}
      </div>
  );
}
