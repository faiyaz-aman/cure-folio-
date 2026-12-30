"use client";

import { useQuery } from "@tanstack/react-query";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";
import {
  EMPTY_OVERVIEW_DATA,
  SYNTHETIC_OVERVIEW_FIXTURE,
} from "./synthetic-fixture";
import type { OverviewPreviewMode, PatientOverviewData } from "./types";

export function isSupabaseConfigured(): boolean {
  return isSupabaseEnvConfigured();
}

/**
 * TanStack Query hook powering the Patient Overview dashboard.
 * - When Supabase env vars are configured (and mode === "synthetic"), fetches `/api/patient/overview`
 *   using the signed-in user's RLS-scoped session.
 * - When Supabase env vars are not configured yet, serves the explicitly badged synthetic UI fixture
 *   or empty/loading/error states.
 */
export function usePatientOverview(mode: OverviewPreviewMode) {
  const supabaseReady = isSupabaseEnvConfigured();

  return useQuery<PatientOverviewData>({
    queryKey: ["patient-overview", mode, supabaseReady],
    queryFn: async () => {
      if (mode === "loading") {
        await new Promise((resolve) => setTimeout(resolve, 60_000));
        return EMPTY_OVERVIEW_DATA;
      }

      if (mode === "error") {
        throw new Error(
          "Could not load patient overview. Verify your connection or Supabase API status.",
        );
      }

      if (mode === "empty") {
        return EMPTY_OVERVIEW_DATA;
      }

      if (supabaseReady) {
        const res = await fetch("/api/patient/overview", { cache: "no-store" });
        if (res.ok) {
          const json = (await res.json()) as { overview?: PatientOverviewData };
          if (json.overview) return json.overview;
        } else if (res.status === 401) {
          throw new Error("Please sign in at /login to load your live patient overview.");
        } else {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error ?? "Failed to load patient overview.");
        }
      }

      return SYNTHETIC_OVERVIEW_FIXTURE;
    },
    retry: false,
    staleTime: supabaseReady ? 15_000 : Infinity,
    refetchInterval: supabaseReady ? 30_000 : false,
  });
}
