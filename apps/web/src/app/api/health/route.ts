import { NextResponse } from "next/server";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "carefolio-web",
    supabaseConfigured: isSupabaseEnvConfigured(),
  });
}
