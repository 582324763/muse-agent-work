import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRateLimiter,
  resolveClientKey,
  UNTRUSTED_CLIENT_KEY
} from "../../apps/web/src/lib/security/rate-limit";

const apiRequest = (method: string, headers: Record<string, string> = {}) =>
  ({
    method,
    nextUrl: new URL("http://localhost/api/cart/items"),
    headers: new Headers(headers)
  }) as never;

/**
 * Minimal header container for values the platform Headers constructor rejects
 * at construction time (raw CRLF injection samples). It implements only get(),
 * which is all resolveClientKey calls, so the production validation path
 * (trusted-proxy switch + SAFE_PEER_PATTERN) stays the code under test.
 */
const rawHeaders = (values: Record<string, string>) =>
  ({
    get: (name: string) => values[name.toLowerCase()] ?? null
  }) as unknown as Headers;

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe("T405 fixed-window limiter", () => {
  it("allows limit requests then returns retryAfter until reset", () => {
    let clock = 1_000_000;
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => clock });
    const hit = () => limiter.check("a");
    expect(hit()).toMatchObject({ allowed: true, remaining: 2, resetAt: 1_060_000 });
    expect(hit()).toMatchObject({ allowed: true, remaining: 1 });
    expect(hit()).toMatchObject({ allowed: true, remaining: 0 });
    expect(hit()).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 60 });
    clock = 1_059_999;
    expect(hit()).toMatchObject({ allowed: false, retryAfterSeconds: 1 });
    clock = 1_060_000;
    expect(hit()).toMatchObject({ allowed: true, remaining: 2, resetAt: 1_120_000 });
  });

  it("isolates distinct keys", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 10_000 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("b").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    expect(limiter.size()).toBe(2);
  });

  it("bounds memory by evicting the oldest bucket", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 10_000, maxEntries: 2 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("b").allowed).toBe(true);
    expect(limiter.check("c").allowed).toBe(true);
    expect(limiter.size()).toBe(2);
    // "a" was evicted, so its next check starts a fresh bucket and is allowed.
    expect(limiter.check("a").allowed).toBe(true);
    limiter.reset();
    expect(limiter.size()).toBe(0);
  });

  it("rejects invalid config including maxEntries", () => {
    expect(() => createRateLimiter({ limit: 0, windowMs: 1000 })).toThrow("positive integers");
    expect(() => createRateLimiter({ limit: 1, windowMs: 0 })).toThrow("positive integers");
    expect(() => createRateLimiter({ limit: 1, windowMs: 1000, maxEntries: 0 })).toThrow(
      "positive integers"
    );
    expect(() => createRateLimiter({ limit: 1, windowMs: 1000, maxEntries: -1 })).toThrow(
      "positive integers"
    );
    expect(() => createRateLimiter({ limit: 1, windowMs: 1000, maxEntries: 1.5 })).toThrow(
      "positive integers"
    );
    expect(() => createRateLimiter({ limit: 1, windowMs: 1000, maxEntries: Number.NaN })).toThrow(
      "positive integers"
    );
  });
});

describe("T405 client key resolution", () => {
  it("ignores client-set IP headers by default", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    expect(resolveClientKey(new Headers())).toBe(UNTRUSTED_CLIENT_KEY);
    const realIp = resolveClientKey(new Headers({ "x-real-ip": "203.0.113.7" }));
    expect(realIp).toBe(UNTRUSTED_CLIENT_KEY);
    const xff = resolveClientKey(new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.9" }));
    expect(xff).toBe(UNTRUSTED_CLIENT_KEY);
  });

  it("uses agreed edge headers only when the trusted proxy switch is enabled", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "1");
    const realIp = resolveClientKey(new Headers({ "x-real-ip": "203.0.113.7" }));
    expect(realIp).toBe("203.0.113.7");
    const xff = resolveClientKey(new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.9" }));
    expect(xff).toBe("203.0.113.9");
    const injectedValue = "1.2.3.4\r\nX-Admin: 1";
    expect(resolveClientKey(rawHeaders({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    const injected = resolveClientKey(rawHeaders({ "x-real-ip": injectedValue }));
    expect(injected).toBe(UNTRUSTED_CLIENT_KEY);
    const invalidHop = resolveClientKey(new Headers({ "x-forwarded-for": "1.2.3.4, bad value" }));
    expect(invalidHop).toBe(UNTRUSTED_CLIENT_KEY);
    expect(resolveClientKey(new Headers())).toBe(UNTRUSTED_CLIENT_KEY);
  });
});

describe("T405 middleware 429", () => {
  it("returns sanitized 429 for writes without affecting read budget", async () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    const { middleware } = await import("../../apps/web/src/middleware");
    const headers = { "x-real-ip": "198.51.100.42" };
    for (let i = 0; i < 30; i += 1) {
      expect(middleware(apiRequest("POST", headers)).status).toBe(200);
    }
    const limited = middleware(apiRequest("POST", headers));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("x-rate-limit-peer")).toBe("untrusted");
    expect(limited.headers.get("retry-after")).toMatch(/^[1-9][0-9]*$/);
    expect(limited.headers.get("cache-control")).toBe("no-store");
    const body = await limited.json();
    expect(body).toEqual({
      error: { code: "RATE_LIMITED", message: "Too many requests. Please try again later." }
    });
    expect(JSON.stringify(body)).not.toContain("198.51.100.42");
    expect(middleware(apiRequest("GET", headers)).status).toBe(200);
  });

  it("does not allow spoofed x-real-ip to rotate buckets by default", async () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    const { middleware } = await import("../../apps/web/src/middleware");
    for (let i = 1; i <= 30; i += 1) {
      expect(middleware(apiRequest("POST", { "x-real-ip": `198.51.100.${i}` })).status).toBe(200);
    }
    expect(middleware(apiRequest("POST", { "x-real-ip": "198.51.100.99" })).status).toBe(429);
  });

  it("buckets by the agreed edge header and separates invalid keys when trusted", async () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "1");
    const { middleware } = await import("../../apps/web/src/middleware");
    const ok = middleware(apiRequest("POST", { "x-real-ip": "198.51.100.1" }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-rate-limit-peer")).toBeNull();
    const invalid = middleware(apiRequest("POST", { "x-real-ip": "bad value" }));
    expect(invalid.status).toBe(200);
    expect(invalid.headers.get("x-rate-limit-peer")).toBe("untrusted");
  });
});
