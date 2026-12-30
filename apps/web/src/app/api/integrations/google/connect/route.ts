import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import {
  getGoogleHealthAuthUrl,
  isGoogleHealthConfigured,
} from "@/lib/integrations/google-health";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  if (!isGoogleHealthConfigured()) {
    return NextResponse.redirect(
      `${origin}/patient?integration_error=google_health_not_configured`,
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(`${origin}/login`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.redirect(`${origin}/login`);
  }

  const state = randomBytes(24).toString("hex");
  const response = NextResponse.redirect(getGoogleHealthAuthUrl(origin, state));
  response.cookies.set("google_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/integrations/google",
    maxAge: 600,
  });
  return response;
}
