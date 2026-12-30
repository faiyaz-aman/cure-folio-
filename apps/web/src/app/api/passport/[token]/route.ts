import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") || "unknown";
}

function summarizeUserAgent(ua: string | null): string {
  if (!ua) return "Browser session";
  if (ua.includes("Edg/")) return "Microsoft Edge";
  if (ua.includes("Chrome/")) return "Google Chrome";
  if (ua.includes("Firefox/")) return "Mozilla Firefox";
  if (ua.includes("Safari/")) return "Apple Safari";
  return "Web browser";
}

function maskIpPrefix(rawIp: string | null): string | null {
  if (!rawIp) return null;
  const first = rawIp.split(",")[0]?.trim() ?? "";
  if (first.includes(".")) {
    const parts = first.split(".");
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : null;
  }
  return first.slice(0, 12) || null;
}

/**
 * Public, token-gated endpoint for a visiting doctor to view ONLY the records
 * explicitly consented to by the patient, while recording access history.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json(
      { error: "Invalid sharing link." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  // Unauthenticated bearer-token surface: apply first-line rate limiting per IP
  // and per token prefix. (Production should also front this with an edge/WAF limiter.)
  const ipLimit = checkRateLimit(`passport:ip:${clientIp(request)}`, {
    limit: 60,
    windowMs: 60_000,
  });
  const tokenLimit = checkRateLimit(`passport:token:${token.slice(0, 16)}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!ipLimit.allowed || !tokenLimit.allowed) {
    const retryAfter = Math.max(ipLimit.retryAfterSeconds, tokenLimit.retryAfterSeconds);
    return NextResponse.json(
      { error: "Too many requests. Please try again shortly." },
      {
        status: 429,
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(retryAfter) },
      },
    );
  }

  const { data: share } = await admin
    .from("passport_shares")
    .select("*")
    .eq("share_token", token)
    .maybeSingle();

  if (!share) {
    return NextResponse.json(
      { error: "Sharing link not found." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  if (share.revoked_at) {
    return NextResponse.json(
      { error: "Access was revoked by the patient.", code: "REVOKED" },
      { status: 410, headers: NO_STORE_HEADERS },
    );
  }

  if (new Date(share.expires_at).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "This sharing link has expired.", code: "EXPIRED" },
      { status: 410, headers: NO_STORE_HEADERS },
    );
  }

  const rxIds: string[] = share.selected_prescriptions ?? [];
  const labIds: string[] = share.selected_lab_reports ?? [];
  const medIds: string[] = share.selected_medications ?? [];

  const [
    { data: patient },
    { data: prescriptions },
    { data: labReports },
    { data: medications },
  ] = await Promise.all([
    admin
      .from("patient_profiles")
      .select("display_name")
      .eq("id", share.patient_id)
      .maybeSingle(),
    rxIds.length > 0
      ? admin
          .from("prescriptions")
          .select(
            "id, reference_code, scan_type, status, hospital_name, doctor_name, prescription_date, prerequisites, verified_medicine_names, created_at",
          )
          .in("id", rxIds)
          .eq("patient_id", share.patient_id)
      : Promise.resolve({ data: [] }),
    labIds.length > 0
      ? admin
          .from("lab_reports")
          .select(
            "id, report_title, lab_name, doctor_name, report_date, summary, results, status, verified_at, created_at",
          )
          .in("id", labIds)
          .eq("patient_id", share.patient_id)
      : Promise.resolve({ data: [] }),
    medIds.length > 0
      ? admin
          .from("medications")
          .select(
            "id, medication_name, strength_value, strength_unit, dose_value, dose_unit, route, frequency, duration_text, original_directions, verification_state, patient_verified_at, created_at",
          )
          .in("id", medIds)
          .eq("patient_id", share.patient_id)
          .eq("is_active", true)
          .not("prescription_id", "is", null)
      : Promise.resolve({ data: [] }),
  ]);

  // Record access event in patient's access history
  await admin.from("passport_share_access_logs").insert({
    share_id: share.id,
    viewer_hint: summarizeUserAgent(request.headers.get("user-agent")),
    ip_prefix: maskIpPrefix(request.headers.get("x-forwarded-for")),
  });

  return NextResponse.json(
    {
      passport: {
        patientName: patient?.display_name ?? "Patient",
        recipientLabel: share.recipient_label,
        expiresAt: share.expires_at,
        createdAt: share.created_at,
        prescriptions: prescriptions ?? [],
        labReports: labReports ?? [],
        medications: medications ?? [],
      },
    },
    { headers: NO_STORE_HEADERS },
  );
}
