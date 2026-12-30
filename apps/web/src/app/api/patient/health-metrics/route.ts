import { NextResponse } from "next/server";
import { decryptToken, encryptToken } from "@/lib/crypto/token-cipher";
import {
  fetchGoogleHealthTodaySummary,
  isGoogleHealthConfigured,
  refreshGoogleToken,
} from "@/lib/integrations/google-health";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface HealthOverviewPayload {
  connections: {
    googleFit: boolean;
  };
  configured: {
    googleFit: boolean;
  };
  metrics: {
    steps: number | null;
    heartRateBpm: number | null;
    caloriesKcal: number | null;
    activeMinutes: number | null;
    distanceKm: number | null;
    sleepHours: number | null;
    lastSyncedAt: string | null;
  };
  syncError?: string | null;
}

function emptyPayload(): HealthOverviewPayload {
  return {
    connections: { googleFit: false },
    configured: {
      googleFit: isGoogleHealthConfigured(),
    },
    metrics: {
      steps: null,
      heartRateBpm: null,
      caloriesKcal: null,
      activeMinutes: null,
      distanceKm: null,
      sleepHours: null,
      lastSyncedAt: null,
    },
  };
}

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(emptyPayload());
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [{ data: profile }, { data: connections }] = await Promise.all([
    supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle(),
    supabase
      .from("health_connections")
      .select("provider, updated_at")
      .eq("user_id", user.id)
      .eq("provider", "google_fit"),
  ]);

  const tz = profile?.timezone || "UTC";
  const todayDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const { data: googleRow } = await supabase
    .from("health_daily_metrics")
    .select("*")
    .eq("user_id", user.id)
    .eq("provider", "google_fit")
    .eq("metric_date", todayDate)
    .maybeSingle();

  const distanceMeters = googleRow?.distance_meters
    ? Number(googleRow.distance_meters)
    : 0;
  const sleepMin = googleRow?.sleep_minutes ?? null;

  const payload: HealthOverviewPayload = {
    connections: {
      googleFit: Boolean(connections && connections.length > 0),
    },
    configured: {
      googleFit: isGoogleHealthConfigured(),
    },
    metrics: {
      steps: googleRow?.steps ?? null,
      heartRateBpm: googleRow?.heart_rate_bpm ?? null,
      caloriesKcal: googleRow?.calories_kcal ?? null,
      activeMinutes: googleRow?.active_minutes ?? null,
      distanceKm:
        distanceMeters > 0 ? Math.round((distanceMeters / 1000) * 10) / 10 : null,
      sleepHours:
        sleepMin !== null ? Math.round((sleepMin / 60) * 10) / 10 : null,
      lastSyncedAt: googleRow?.synced_at ?? null,
    },
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * Refreshes Google Fit token if needed and pulls fresh today metrics.
 */
export async function POST() {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [{ data: profile }, { data: conn }] = await Promise.all([
    admin.from("profiles").select("timezone").eq("id", user.id).maybeSingle(),
    admin
      .from("health_connections")
      .select("*")
      .eq("user_id", user.id)
      .eq("provider", "google_fit")
      .maybeSingle(),
  ]);

  const tz = profile?.timezone || "UTC";
  let syncError: string | null = null;

  if (conn) {
    try {
      let accessToken = decryptToken(conn.access_token as string);
      const refreshToken = conn.refresh_token
        ? decryptToken(conn.refresh_token as string)
        : null;
      const isExpired =
        conn.expires_at && new Date(conn.expires_at).getTime() <= Date.now() + 60_000;

      if (isExpired && refreshToken) {
        const refreshed = await refreshGoogleToken(refreshToken);
        accessToken = refreshed.access_token;
        await admin
          .from("health_connections")
          .update({
            access_token: encryptToken(refreshed.access_token),
            ...(refreshed.refresh_token
              ? { refresh_token: encryptToken(refreshed.refresh_token) }
              : {}),
            expires_at: new Date(
              Date.now() + refreshed.expires_in * 1000,
            ).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", conn.id);
      }

      const summary = await fetchGoogleHealthTodaySummary(accessToken, tz);
      await admin.from("health_daily_metrics").upsert(
        {
          user_id: user.id,
          provider: "google_fit",
          metric_date: summary.metricDate,
          steps: summary.steps,
          heart_rate_bpm: summary.heartRateBpm,
          calories_kcal: summary.caloriesKcal,
          active_minutes: summary.activeMinutes,
          distance_meters: summary.distanceMeters,
          sleep_minutes: summary.sleepMinutes,
          raw_summary: summary.rawSummary,
          synced_at: new Date().toISOString(),
        },
        { onConflict: "user_id,provider,metric_date" },
      );
    } catch (err) {
      syncError = err instanceof Error ? err.message : "Google Fit sync failed";
    }
  }

  const res = await GET();
  const data = (await res.json()) as HealthOverviewPayload;
  return NextResponse.json(
    { ...data, syncError },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await supabase
    .from("health_connections")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", "google_fit");

  return NextResponse.json({ disconnected: "google_fit" });
}
