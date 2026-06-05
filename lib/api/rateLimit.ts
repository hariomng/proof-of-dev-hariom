/**
 * In-memory sliding-window rate limiter for API routes.
 *
 * Suitable for single-instance dev/small deployments. For multi-instance
 * production, replace the Map store with Redis or a shared cache.
 */

export interface RateLimitOptions {
  /** Window length in milliseconds */
  windowMs: number;
  /** Max requests allowed per window per key */
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the client may retry (when blocked) */
  retryAfterSec?: number;
  remaining: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/**
 * Resolves a client identifier for rate limiting.
 * Prefers the first X-Forwarded-For hop when behind a proxy.
 */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "anonymous";
}

/**
 * Fixed-window counter per key. Resets when the window expires.
 */
export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    return {
      allowed: true,
      remaining: options.maxRequests - 1,
    };
  }

  if (bucket.count >= options.maxRequests) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((bucket.resetAt - now) / 1000),
    );
    return {
      allowed: false,
      retryAfterSec,
      remaining: 0,
    };
  }

  bucket.count += 1;
  return {
    allowed: true,
    remaining: options.maxRequests - bucket.count,
  };
}

/** Default limits for expensive on-chain analysis */
export const ANALYZE_RATE_LIMIT: RateLimitOptions = {
  windowMs: 60_000,
  maxRequests: 10,
};
