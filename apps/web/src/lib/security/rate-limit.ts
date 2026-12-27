/** T405: deterministic in-process fixed-window rate limiter (no external storage). */
export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
  maxEntries?: number;
}) {
  const { limit, windowMs, now = () => Date.now(), maxEntries = 10_000 } = options;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    !Number.isInteger(windowMs) ||
    windowMs < 1 ||
    !Number.isInteger(maxEntries) ||
    maxEntries < 1
  ) {
    throw new Error("limit, windowMs and maxEntries must be positive integers");
  }
  const buckets = new Map<string, { count: number; resetAt: number }>();
  function boundSize(): void {
    if (buckets.size <= maxEntries) return;
    const time = now();
    for (const [key, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(key);
    while (buckets.size > maxEntries) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }
  return {
    check(key: string): RateLimitDecision {
      const time = now();
      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= time) {
        const resetAt = time + windowMs;
        buckets.set(key, { count: 1, resetAt });
        boundSize();
        return {
          allowed: true,
          limit,
          remaining: limit - 1,
          retryAfterSeconds: Math.ceil(windowMs / 1000),
          resetAt
        };
      }
      const allowed = existing.count < limit;
      if (allowed) existing.count += 1;
      boundSize();
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - existing.count),
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - time) / 1000)),
        resetAt: existing.resetAt
      };
    },
    reset: () => buckets.clear(),
    size: () => buckets.size
  };
}
const SAFE_PEER_PATTERN = /^[A-Za-z0-9._:[\]-]{1,64}$/;
/**
 * Deployment entry contract (C-11 undecided): client-set x-real-ip and
 * x-forwarded-for are untrusted by default, because rotating either header
 * lets an attacker rotate rate-limit buckets. Only set TRUST_PROXY_HEADERS=1
 * (non-secret deployment switch) when the trusted edge STRICTLY OVERWRITES
 * x-real-ip with the authenticated peer IP and STRIPS/REWRITES inbound
 * x-real-ip and x-forwarded-for before forwarding to this app (rightmost
 * x-forwarded-for hop is least spoofable).
 */
export const UNTRUSTED_CLIENT_KEY = "untrusted";
export function resolveClientKey(headers: Headers): string {
  if (process.env.TRUST_PROXY_HEADERS !== "1") return UNTRUSTED_CLIENT_KEY;
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && SAFE_PEER_PATTERN.test(realIp)) return realIp;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((hop) => hop.trim())
      .filter(Boolean);
    const last = hops[hops.length - 1];
    if (last && SAFE_PEER_PATTERN.test(last)) return last;
  }
  return UNTRUSTED_CLIENT_KEY;
}
