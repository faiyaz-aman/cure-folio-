"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Flame,
  Footprints,
  HeartPulse,
  Moon,
  RefreshCw,
  Route as RouteIcon,
  Timer,
} from "lucide-react";
import { useState } from "react";
import type { HealthOverviewPayload } from "@/app/api/patient/health-metrics/route";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { OverviewPreviewMode } from "@/lib/overview/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

type HealthTab = "activity" | "heart" | "workouts";

export interface HealthOverviewCardProps {
  previewMode?: OverviewPreviewMode;
}

const SYNTHETIC_PREVIEW: HealthOverviewPayload = {
  connections: { googleFit: true },
  configured: { googleFit: true },
  metrics: {
    steps: 7840,
    heartRateBpm: 74,
    caloriesKcal: 412,
    activeMinutes: 46,
    distanceKm: 5.6,
    sleepHours: 7.4,
    lastSyncedAt: new Date().toISOString(),
  },
};

export function HealthOverviewCard({ previewMode = "synthetic" }: HealthOverviewCardProps) {
  const supabaseReady = isSupabaseEnvConfigured();
  const isLive = supabaseReady && previewMode === "synthetic";
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<HealthTab>("activity");

  const healthQuery = useQuery({
    queryKey: ["patient-health-metrics"],
    enabled: isLive,
    queryFn: async () => {
      const res = await fetch("/api/patient/health-metrics", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load health metrics");
      return (await res.json()) as HealthOverviewPayload;
    },
  });

  const syncMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/patient/health-metrics", { method: "POST" });
      if (!res.ok) throw new Error("Sync failed");
      return (await res.json()) as HealthOverviewPayload;
    },
    onSuccess: (fresh) => {
      queryClient.setQueryData(["patient-health-metrics"], fresh);
    },
  });

  const payload = !isLive ? SYNTHETIC_PREVIEW : healthQuery.data;

  const m = payload?.metrics;
  const anyConnected = Boolean(payload?.connections.googleFit);

  const tiles =
    tab === "activity"
      ? [
          {
            label: "Steps",
            status: m?.steps != null ? (m.steps >= 7000 ? "On track" : "Active") : "Not synced",
            value: m?.steps != null ? m.steps.toLocaleString() : "—",
            unit: m?.steps != null ? "steps" : "",
            icon: Footprints,
            tint: "bg-accent-mint text-primary",
          },
          {
            label: "Distance",
            status: m?.distanceKm != null ? "Today" : "Not synced",
            value: m?.distanceKm != null ? `${m.distanceKm}` : "—",
            unit: m?.distanceKm != null ? "km" : "",
            icon: RouteIcon,
            tint: "bg-info-container text-info",
          },
          {
            label: "Active Time",
            status: m?.activeMinutes != null ? "Good" : "Not synced",
            value: m?.activeMinutes != null ? `${m.activeMinutes}` : "—",
            unit: m?.activeMinutes != null ? "min" : "",
            icon: Timer,
            tint: "bg-warning-container text-warning",
          },
          {
            label: "Calories",
            status: m?.caloriesKcal != null ? "Burned" : "Not synced",
            value: m?.caloriesKcal != null ? `${m.caloriesKcal}` : "—",
            unit: m?.caloriesKcal != null ? "kcal" : "",
            icon: Flame,
            tint: "bg-danger-container text-danger",
          },
        ]
      : tab === "heart"
        ? [
            {
              label: "Heart Rate",
              status:
                m?.heartRateBpm != null
                  ? m.heartRateBpm <= 100
                    ? "Normal"
                    : "Elevated"
                  : "Not synced",
              value: m?.heartRateBpm != null ? `${m.heartRateBpm}` : "—",
              unit: m?.heartRateBpm != null ? "bpm" : "",
              icon: HeartPulse,
              tint: "bg-danger-container text-danger",
            },
            {
              label: "Active Minutes",
              status: m?.activeMinutes != null ? "Cardio" : "Not synced",
              value: m?.activeMinutes != null ? `${m.activeMinutes}` : "—",
              unit: m?.activeMinutes != null ? "min" : "",
              icon: Activity,
              tint: "bg-accent-mint text-primary",
            },
            {
              label: "Energy Burn",
              status: m?.caloriesKcal != null ? "Today" : "Not synced",
              value: m?.caloriesKcal != null ? `${m.caloriesKcal}` : "—",
              unit: m?.caloriesKcal != null ? "kcal" : "",
              icon: Flame,
              tint: "bg-warning-container text-warning",
            },
            {
              label: "Steps",
              status: m?.steps != null ? "Synced" : "Not synced",
              value: m?.steps != null ? m.steps.toLocaleString() : "—",
              unit: "",
              icon: Footprints,
              tint: "bg-info-container text-info",
            },
          ]
        : [
            {
              label: "Sleep",
              status:
                m?.sleepHours != null
                  ? m.sleepHours >= 7
                    ? "Good"
                    : "Low"
                  : "Google Fit",
              value: m?.sleepHours != null ? `${m.sleepHours}` : "—",
              unit: m?.sleepHours != null ? "hrs" : "",
              icon: Moon,
              tint: "bg-info-container text-info",
            },
            {
              label: "Calories",
              status: m?.caloriesKcal != null ? "Today" : "Not synced",
              value: m?.caloriesKcal != null ? `${m.caloriesKcal}` : "—",
              unit: m?.caloriesKcal != null ? "kcal" : "",
              icon: Flame,
              tint: "bg-warning-container text-warning",
            },
            {
              label: "Distance",
              status: m?.distanceKm != null ? "Today" : "Not synced",
              value: m?.distanceKm != null ? `${m.distanceKm}` : "—",
              unit: m?.distanceKm != null ? "km" : "",
              icon: RouteIcon,
              tint: "bg-accent-mint text-primary",
            },
            {
              label: "Moving Time",
              status: m?.activeMinutes != null ? "Today" : "Not synced",
              value: m?.activeMinutes != null ? `${m.activeMinutes}` : "—",
              unit: m?.activeMinutes != null ? "min" : "",
              icon: Timer,
              tint: "bg-surface text-on-surface-muted",
            },
          ];

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold leading-[24px] text-on-surface">
            Health Overview
          </h2>
          <p className="text-[12px] text-on-surface-muted">
            {!isLive
              ? "Sample fitness telemetry · Connect Google Health in live mode"
              : anyConnected
                ? m?.lastSyncedAt
                  ? `Synced at ${new Date(m.lastSyncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · Note: phone apps upload to Google Fit cloud periodically`
                  : "Synced from Google Health / Fit"
                : "Connect Google Health / Fit to display live steps, heart rate & sleep"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLive && (
            <>
              {!payload?.connections.googleFit && (
                <a
                  href="/api/integrations/google/connect"
                  className="inline-flex items-center rounded-[8px] border border-outline bg-surface px-2.5 py-1.5 text-[12px] font-medium text-on-surface hover:bg-surface-card"
                >
                  Connect Google Health
                </a>
              )}
              {anyConnected && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={syncMutation.isPending}
                  onClick={() => syncMutation.mutate()}
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(
                      "h-3.5 w-3.5",
                      syncMutation.isPending && "animate-spin",
                    )}
                  />
                  <span>{syncMutation.isPending ? "Syncing…" : "Today · Sync"}</span>
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Pill Category Tabs */}
      {payload?.syncError && (
        <p className="rounded-[8px] border border-danger-outline bg-danger-container px-3 py-2 text-[12px] text-on-danger-container">
          Sync issue: {payload.syncError}
        </p>
      )}
      <div
        role="tablist"
        aria-label="Health overview categories"
        className="flex flex-wrap items-center gap-1 rounded-[999px] border border-outline bg-surface p-1"
      >
        {(
          [
            { id: "activity", label: "Activity & Steps" },
            { id: "heart", label: "Heart" },
            { id: "workouts", label: "Workouts & Sleep" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              "flex-1 rounded-[999px] px-3 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap",
              tab === item.id
                ? "bg-primary text-on-primary shadow-card"
                : "text-on-surface-muted hover:text-on-surface",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 4-Tile Metric Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <div
              key={tile.label}
              className="rounded-[12px] border border-outline bg-surface-card p-3.5 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={cn(
                    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                    tile.tint,
                  )}
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-on-surface">
                    {tile.label}
                  </p>
                  <p className="truncate text-[11px] font-medium text-primary">
                    {tile.status}
                  </p>
                </div>
              </div>
              <p className="truncate text-[20px] font-bold leading-[26px] text-on-surface tabular-nums">
                {tile.value}
                {tile.unit ? (
                  <span className="ml-1 text-[13px] font-medium text-on-surface-muted">
                    {tile.unit}
                  </span>
                ) : null}
              </p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
