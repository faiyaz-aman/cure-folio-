import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { generateLinkCode } from "@/lib/whatsapp/identity";

export async function POST() {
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

  const limit = checkRateLimit(`wa:link-code:${user.id}`, {
    limit: 5,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: `Too many code requests. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).`,
      },
      { status: 429 },
    );
  }

  const generated = await generateLinkCode(user.id);
  if (!generated.ok) {
    return NextResponse.json({ error: generated.error }, { status: 500 });
  }

  const cfg = getWhatsAppConfig();
  const businessDigits = cfg.businessNumber
    ? cfg.businessNumber.replace(/\D/g, "")
    : "";
  const waMeUrl = businessDigits
    ? `https://wa.me/${businessDigits}?text=${encodeURIComponent(`START ${generated.code}`)}`
    : null;

  return NextResponse.json({
    code: generated.code,
    expiresAt: generated.expiresAt,
    businessNumber: cfg.businessNumber,
    waMeUrl,
    sendCommand: `START ${generated.code}`,
  });
}
