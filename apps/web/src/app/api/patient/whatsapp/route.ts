import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { disconnectWhatsApp, getActiveIdentityForUser } from "@/lib/whatsapp/identity";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [identity, cfg] = await Promise.all([
    getActiveIdentityForUser(user.id),
    Promise.resolve(getWhatsAppConfig()),
  ]);

  return NextResponse.json({
    connected: Boolean(identity),
    phoneNumber: identity?.phone_e164 ?? null,
    linkedAt: identity?.created_at ?? null,
    optedOut: Boolean(identity?.opted_out_at),
    configured: Boolean(cfg.accessToken && cfg.phoneNumberId),
    businessNumber: cfg.businessNumber,
  });
}

export async function DELETE() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await disconnectWhatsApp(user.id);
  return NextResponse.json(result);
}
