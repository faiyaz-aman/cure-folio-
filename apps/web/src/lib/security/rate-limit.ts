/**
 * Lightweight in-memory fixed-window rate limiter.
 *
 * Provides a first line of defence for unauthenticated token endpoints. On
 * serverless platforms each instance has its own memory, so this complements
 * (rather than replaces) an edge/WAF or Redis-backed limiter in production.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
  now = Date.now(),
): RateLimitResult {
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + options.windowMs };
    buckets.set(key, bucket);
  }

  if (buckets.size > MAX_TRACKED_KEYS) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }

  bucket.count += 1;
  const remaining = Math.max(0, options.limit - bucket.count);
  const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

  return {
    allowed: bucket.count <= options.limit,
    remaining,
    retryAfterSeconds,
  };
}

/** Test helper — clears all buckets. */
export function resetRateLimitStore(): void {
  buckets.clear();
}
