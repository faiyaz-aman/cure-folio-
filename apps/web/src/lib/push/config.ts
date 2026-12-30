import "server-only";

/**
 * Central runtime accessors for Web Push configuration.
 *
 * Prefer reading these at request time (server-side) rather than relying on
 * `NEXT_PUBLIC_*` build-time inlining in client components: values added in a
 * hosting dashboard are visible to server code as soon as the deployment has
 * the env var. `VAPID_PUBLIC_KEY` is accepted as a fallback alias for
 * deployments that didn't use the `NEXT_PUBLIC_` prefix.
 */
export function getVapidPublicKey(): string {
  return (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ??
    process.env.VAPID_PUBLIC_KEY ??
    ""
  ).trim();
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    getVapidPublicKey() &&
      process.env.VAPID_PRIVATE_KEY?.trim() &&
      process.env.VAPID_SUBJECT?.trim(),
  );
}
