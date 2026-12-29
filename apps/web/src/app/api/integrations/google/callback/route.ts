import { NextResponse } from "next/server";
import {
  exchangeGoogleCode,
  fetchGoogleHealthTodaySummary,
} from "@/lib/integrations/google-health";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const code = url.searchParams.get("code");
  const errParam = url.searchParams.get("error");

  if (errParam || !code) {
    return NextResponse.redirect(`${origin}/patient?integration_error=google_denied`);
  }

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.redirect(`${origin}/patient?integration_error=supabase_missing`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.redirect(`${origin}/login`);
  }

  try {
    const token = await exchangeGoogleCode(code, origin);
    const expiresAt = new Date(Date.now() + token.expires_in * 1000).toISOString();

    await admin.from("health_connections").upsert(
      {
        user_id: user.id,
        provider: "google_fit",
        access_token: token.access_token,
        ...(token.refresh_token ? { refresh_token: token.refresh_token } : {}),
        expires_at: expiresAt,
        scope: token.scope ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,provider" },
    );

    const { data: profile } = await admin
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .maybeSingle();

    const summary = await fetchGoogleHealthTodaySummary(
      token.access_token,
      profile?.timezone || "UTC",
    );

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

    return NextResponse.redirect(`${origin}/patient?connected=google_fit`);
  } catch {
    return NextResponse.redirect(
      `${origin}/patient?integration_error=google_exchange_failed`,
    );
  }
}
