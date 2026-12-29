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

  return NextResponse.redirect(getGoogleHealthAuthUrl(origin, user.id));
}
