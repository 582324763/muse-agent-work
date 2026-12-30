import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROUTE_TEMPLATES } from "../../apps/web/src/lib/observability/log-schema";

type MiddlewareModule = typeof import("../../apps/web/src/middleware");
const requireFromWeb = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { unstable_doesMiddlewareMatch } = (await import(
  pathToFileURL(requireFromWeb.resolve("next/experimental/testing/server")).href
)) as {
  unstable_doesMiddlewareMatch: (input: { config: { matcher?: unknown }; url: string }) => boolean;
};

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INBOUND_ID = "11111111-1111-4111-8111-111111111111";
const SENTINEL = {
  query: "sentinel-query-7f3a",
  slug: "sentinel-slug-8c1d",
  variant: "sentinel-variant-9e2b",
  cookie: "sentinel-cookie-2a4f",
  authorization: "sentinel-auth-5d6c",
  ip: "sentinel-ip-93fe"
};
const SENTINEL_HEADERS = {
  "x-request-id": INBOUND_ID,
  "x-real-ip": SENTINEL.ip,
  "x-forwarded-for": SENTINEL.ip,
  cookie: `session=${SENTINEL.cookie}`,
  authorization: `Bearer ${SENTINEL.authorization}`
};
const ROUTES = [
  { method: "GET", path: "/api/products", template: "/api/products" },
  { method: "GET", path: `/api/products/${SENTINEL.slug}`, template: "/api/products/[slug]" },
  { method: "GET", path: "/api/categories", template: "/api/categories" },
  { method: "GET", path: "/api/cart", template: "/api/cart" },
  { method: "POST", path: "/api/cart/items", template: "/api/cart/items" },
  {
    method: "PATCH",
    path: `/api/cart/items/${SENTINEL.variant}`,
    template: "/api/cart/items/[variantId]"
  },
  {
    method: "DELETE",
    path: `/api/cart/items/${SENTINEL.variant}`,
    template: "/api/cart/items/[variantId]"
  }
] as const;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

const request = (method: string, path: string, headers: Record<string, string> = {}) =>
  ({ method, nextUrl: new URL(`http://localhost${path}`), headers: new Headers(headers) }) as never;

const loadMiddleware = async () => {
  vi.resetModules();
  return import("../../apps/web/src/middleware");
};

const captureStdout = () => {
  const chunks: Buffer[] = [];
  const write = vi.spyOn(process.stdout, "write").mockImplementation(((
    chunk: string | Uint8Array
  ) => {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk));
    return true;
  }) as never);
  return {
    write,
    bytes: () => Buffer.concat(chunks),
    text: () => Buffer.concat(chunks).toString("utf8"),
    clear: () => {
      chunks.length = 0;
    }
  };
};

const silenceDiagnostics = () => {
  const spies = [
    vi.spyOn(process.stderr, "write"),
    vi.spyOn(console, "log"),
    vi.spyOn(console, "info"),
    vi.spyOn(console, "warn"),
    vi.spyOn(console, "error"),
    vi.spyOn(console, "debug")
  ];
  for (const spy of spies) spy.mockImplementation((() => true) as never);
  return spies;
};

const blockNetwork = () => {
  const blocked = vi.fn(() => {
    throw new Error("network blocked");
  });
  vi.stubGlobal("fetch", blocked);
  vi.stubGlobal("WebSocket", blocked);
  vi.stubGlobal("XMLHttpRequest", blocked);
  return blocked;
};

const primeLimiters = (middleware: MiddlewareModule["middleware"]) => {
  for (let i = 0; i < 120; i += 1) {
    expect(middleware(request("GET", "/api/products")).status).toBe(200);
  }
  for (let i = 0; i < 30; i += 1) {
    expect(middleware(request("POST", "/api/cart/items")).status).toBe(200);
  }
};

describe("T407 E-2 middleware logging", () => {
  it("logs exactly one warn record per 429 for all seven API method/template registrations", async () => {
    const stdout = captureStdout();
    const diagnostics = silenceDiagnostics();
    const network = blockNetwork();
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    const { middleware } = await loadMiddleware();
    primeLimiters(middleware);
    expect(stdout.bytes()).toEqual(Buffer.alloc(0));
    const responses = ROUTES.map((route) =>
      middleware(request(route.method, `${route.path}?probe=${SENTINEL.query}`, SENTINEL_HEADERS))
    );
    for (const response of responses) expect(response.status).toBe(429);
    const raw = stdout.text();
    const lines = raw.trimEnd().split("\n");
    expect(lines).toHaveLength(7);
    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(new Set(records.map((record) => record.request_id)).size).toBe(7);
    for (const route of ROUTES) {
      expect(ROUTE_TEMPLATES).toContain(route.template);
      const record = records.find(
        (item) => item.http_method === route.method && item.route === route.template
      );
      expect(record).toBeDefined();
      if (record === undefined) throw new Error(`missing ${route.method} ${route.template}`);
      expect(Object.keys(record).sort()).toEqual([
        "duration_ms",
        "error_code",
        "event",
        "http_method",
        "level",
        "request_id",
        "route",
        "status_code",
        "timestamp"
      ]);
      expect(record).toMatchObject({
        level: "warn",
        event: "http.request.completed",
        route: route.template,
        http_method: route.method,
        status_code: 429,
        error_code: "RATE_LIMITED"
      });
      expect(record.request_id).toMatch(UUID_V4);
      expect(record.request_id).not.toBe(INBOUND_ID);
      expect(record.duration_ms).toEqual(expect.any(Number));
      expect(record.duration_ms as number).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(record.duration_ms)).toBe(true);
      expect(new Date(record.timestamp as string).toISOString()).toBe(record.timestamp);
    }
    for (const sentinel of [...Object.values(SENTINEL), INBOUND_ID, "untrusted", "probe="]) {
      expect(raw).not.toContain(sentinel);
    }
    for (const spy of diagnostics) expect(spy).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it("emits zero lines for allowed requests and unknown API 429s", async () => {
    const stdout = captureStdout();
    const diagnostics = silenceDiagnostics();
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    const { middleware } = await loadMiddleware();
    expect(middleware(request("GET", "/api/products")).status).toBe(200);
    expect(
      middleware(request("GET", `/api/unknown/${SENTINEL.slug}?probe=${SENTINEL.query}`)).status
    ).toBe(200);
    for (let i = 0; i < 30; i += 1) {
      expect(middleware(request("POST", "/api/cart/items")).status).toBe(200);
    }
    expect(stdout.bytes()).toEqual(Buffer.alloc(0));
    const response = middleware(
      request("POST", `/api/private/${SENTINEL.slug}?probe=${SENTINEL.query}`, SENTINEL_HEADERS)
    );
    expect(response.status).toBe(429);
    expect(stdout.bytes()).toEqual(Buffer.alloc(0));
    expect(stdout.text()).not.toContain(SENTINEL.slug);
    expect(stdout.text()).not.toContain(SENTINEL.query);
    for (const spy of diagnostics) expect(spy).not.toHaveBeenCalled();
  });

  it("bypasses only exact /health without logging, limiting or CSP injection", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    const stdout = captureStdout();
    const diagnostics = silenceDiagnostics();
    const { middleware, config } = await loadMiddleware();
    expect(config.runtime).toBe("nodejs");
    expect(config.matcher).toEqual(["/((?!_next/static|_next/image|favicon.ico|health$).*)"]);
    expect(unstable_doesMiddlewareMatch({ config, url: "http://localhost/health" })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: "http://localhost/health?probe=1" })).toBe(
      false
    );
    expect(unstable_doesMiddlewareMatch({ config, url: "http://localhost/healthz" })).toBe(true);
    expect(unstable_doesMiddlewareMatch({ config, url: "http://localhost/en/health" })).toBe(true);
    for (let i = 0; i < 125; i += 1) {
      const response = middleware(request("GET", "/health"));
      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("content-security-policy")).toBeNull();
      expect(response.headers.get("x-middleware-request-content-security-policy")).toBeNull();
      expect(response.headers.get("x-middleware-request-x-nonce")).toBeNull();
    }
    for (const path of ["/healthz", "/en/health"]) {
      const response = middleware(request("GET", path));
      expect(response.status).toBe(200);
      const csp = response.headers.get("content-security-policy");
      expect(csp).toContain("script-src 'self' 'nonce-");
      expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
      expect(response.headers.get("x-middleware-request-x-nonce")).toMatch(/^[A-Za-z0-9+/]{24}$/);
    }
    const { GET: healthGet } = await import("../../apps/web/src/app/health/route");
    const health = await healthGet();
    expect(health.status).toBe(200);
    expect(health.headers.get("content-type")).toBe("application/json");
    expect(health.headers.get("cache-control")).toBe("no-store");
    expect(await health.json()).toEqual({ status: "ok" });
    expect(stdout.bytes()).toEqual(Buffer.alloc(0));
    for (const spy of diagnostics) expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the 429 response unchanged when stdout backpressures or throws", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T00:00:00.000Z"));
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    const stdout = captureStdout();
    const diagnostics = silenceDiagnostics();
    const { middleware } = await loadMiddleware();
    for (let i = 0; i < 30; i += 1) {
      expect(middleware(request("POST", "/api/cart/items")).status).toBe(200);
    }
    stdout.clear();
    const baseline = middleware(request("POST", "/api/cart/items"));
    const body = await baseline.text();
    const headers = [...baseline.headers.entries()].sort();
    expect(baseline.status).toBe(429);
    expect(stdout.text().trimEnd().split("\n")).toHaveLength(1);
    for (const mode of ["backpressure", "throw"] as const) {
      stdout.write.mockImplementation((() => {
        if (mode === "throw") throw new Error("stdout blocked");
        return false;
      }) as never);
      let response: ReturnType<MiddlewareModule["middleware"]> | undefined;
      expect(() => {
        response = middleware(request("POST", "/api/cart/items", SENTINEL_HEADERS));
      }).not.toThrow();
      if (response === undefined) throw new Error("missing 429 response");
      expect(response.status).toBe(429);
      expect([...response.headers.entries()].sort()).toEqual(headers);
      expect(await response.text()).toBe(body);
    }
    for (const spy of diagnostics) expect(spy).not.toHaveBeenCalled();
  });

  it("keeps middleware and its logging chain free of network clients, SDKs, URLs and secrets", () => {
    const files = [
      "middleware.ts",
      "app/api/_lib/request-logging.ts",
      "lib/observability/log-emitter.ts",
      "lib/observability/validate-log-event.ts",
      "lib/observability/stdout-log-sink.ts"
    ];
    const sources = files.map((file) =>
      readFileSync(new URL(`../../apps/web/src/${file}`, import.meta.url), "utf8")
    );
    const forbidden = [
      /\b(?:fetch|WebSocket|XMLHttpRequest|EventSource|axios|Sentry)\b/,
      /\bDSN\b/,
      /https?:\/\//,
      /\b(?:api[_-]?key|client[_-]?secret|token|password)\b/i
    ];
    for (const source of sources) {
      for (const pattern of forbidden) expect(source).not.toMatch(pattern);
      const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
      for (const specifier of imports) {
        expect(specifier).not.toMatch(
          /^(?:node:)?(?:https?|http2|net|tls|dgram|dns)(?:\/promises)?$/
        );
      }
    }
  });
});
