/**
 * Resolve the public base URL used in share links and WhatsApp replies.
 * Falls back to localhost only when no deployment URL is available.
 */
export function getAppBaseUrl(): string {
  const explicit =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "");
  const base = explicit || "http://localhost:3000";
  return base.replace(/\/+$/, "");
}
