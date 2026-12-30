import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { encryptToken } from "@/lib/crypto/token-cipher";
import {
  exchangeGoogleCode,
  fetchGoogleHealthTodaySummary,
} from "@/lib/integrations/google-health";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function statesMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function redirectAndClearState(origin: string, path: string) {
  const response = NextResponse.redirect(`${origin}${path}`);
  response.cookies.set("google_oauth_state", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/integrations/google",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = url.origin;
  const code = url.searchParams.get("code");
  const errParam = url.searchParams.get("error");
  const state = url.searchParams.get("state") ?? undefined;
  const cookieState = request.cookies.get("google_oauth_state")?.value;

  if (errParam || !code) {
    return redirectAndClearState(origin, "/patient?integration_error=google_denied");
  }

  if (!statesMatch(state, cookieState)) {
    return redirectAndClearState(
      origin,
      "/patient?integration_error=google_state_mismatch",
    );
  }

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return redirectAndClearState(
      origin,
      "/patient?integration_error=supabase_missing",
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return redirectAndClearState(origin, "/login");
  }

  try {
    const token = await exchangeGoogleCode(code, origin);
    const expiresAt = new Date(Date.now() + token.expires_in * 1000).toISOString();

    await admin.from("health_connections").upsert(
      {
        user_id: user.id,
        provider: "google_fit",
        access_token: encryptToken(token.access_token),
        ...(token.refresh_token
          ? { refresh_token: encryptToken(token.refresh_token) }
          : {}),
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

    return redirectAndClearState(origin, "/patient?connected=google_fit");
  } catch {
    return redirectAndClearState(
      origin,
      "/patient?integration_error=google_exchange_failed",
    );
  }
}
