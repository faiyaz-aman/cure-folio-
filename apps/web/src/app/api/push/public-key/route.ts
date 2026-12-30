import { NextResponse } from "next/server";
import { getVapidPublicKey } from "@/lib/push/config";

export const dynamic = "force-dynamic";

/**
 * Returns the VAPID public key (public by design) at runtime so the browser
 * does not depend on build-time NEXT_PUBLIC_* inlining. Only the public key is
 * exposed; private key and subject remain server-side.
 */
export async function GET() {
  const publicKey = getVapidPublicKey();

  return NextResponse.json(
    { publicKey },
    { headers: { "Cache-Control": "no-store" } },
  );
}
