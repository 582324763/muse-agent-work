import { afterEach, describe, expect, it, vi } from "vitest";
import * as healthRoute from "../route";

const CANONICAL_BODY = '{"status":"ok"}';
const FORBIDDEN_TERMS = [
  "version",
  "env",
  "environment",
  "stack",
  "dsn",
  "database",
  "db",
  "host",
  "path",
  "token",
  "secret",
  "password",
  "cookie",
  "authorization",
  "error",
  "exception",
  "trace",
  "build",
  "commit",
  "node",
  "next",
  "dependency",
  "uptime",
  "pid"
];
const SENTINELS = {
  query: "SENTINEL_T407_QUERY_9f3a",
  auth: "SENTINEL_T407_AUTH_7c1e",
  cookie: "SENTINEL_T407_COOKIE_4b8d",
  requestId: "SENTINEL_T407_REQUEST_ID_2e6f",
  clientIp: "SENTINEL_T407_CLIENT_IP_d0a5"
} as const;
const NON_GET_METHODS = ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

async function readRawBody(response: Response): Promise<Uint8Array> {
  return new Uint8Array(await response.arrayBuffer());
}

function expectCanonicalResponse(response: Response, rawBody: Uint8Array): void {
  expect(response.status).toBe(200);
  expect(new TextDecoder().decode(rawBody)).toBe(CANONICAL_BODY);
  expect(Array.from(rawBody)).toEqual(Array.from(new TextEncoder().encode(CANONICAL_BODY)));
  const parsed = JSON.parse(new TextDecoder().decode(rawBody)) as Record<string, unknown>;
  expect(parsed).toEqual({ status: "ok" });
  expect(Object.keys(parsed)).toEqual(["status"]);
  expect(parsed.status).toBe("ok");
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(response.headers.get("set-cookie")).toBeNull();
  expect([...response.headers.keys()].sort()).toEqual(["cache-control", "content-type"]);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("GET /health contract", () => {
  it("returns 200 with the exact canonical raw body and only status=ok", async () => {
    const response = await healthRoute.GET();
    const rawBody = await readRawBody(response);
    expectCanonicalResponse(response, rawBody);
  });

  it("sets exact Content-Type and Cache-Control headers and no Set-Cookie", async () => {
    const response = await healthRoute.GET();
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("content-type")?.toLowerCase()).not.toContain("charset");
  });

  it("ignores query, Authorization, Cookie and x-request-id sentinels without echoing them", async () => {
    const request = new Request(
      `https://health.invalid/health?probe=${SENTINELS.query}&token=${SENTINELS.query}`,
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${SENTINELS.auth}`,
          cookie: `session=${SENTINELS.cookie}`,
          "x-request-id": SENTINELS.requestId,
          "x-forwarded-for": SENTINELS.clientIp
        }
      }
    );
    const handler = healthRoute.GET as unknown as (
      incoming: Request
    ) => Response | Promise<Response>;
    const response = await handler(request);
    const rawBody = await readRawBody(response);
    expectCanonicalResponse(response, rawBody);
    const text = new TextDecoder().decode(rawBody);
    const headerDump = JSON.stringify(Object.fromEntries(response.headers.entries()));
    for (const sentinel of Object.values(SENTINELS)) {
      expect(text).not.toContain(sentinel);
      expect(headerDump).not.toContain(sentinel);
    }
  });

  it("contains no forbidden diagnostic fields or values", async () => {
    const response = await healthRoute.GET();
    const body = await response.text();
    expect(body).toBe(CANONICAL_BODY);
    const parsed = JSON.parse(body) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(["status"]);
    const lowered = body.toLowerCase();
    for (const term of FORBIDDEN_TERMS) {
      expect(Object.prototype.hasOwnProperty.call(parsed, term)).toBe(false);
      expect(lowered).not.toContain(term);
    }
    for (const term of FORBIDDEN_TERMS) {
      expect(response.headers.has(term)).toBe(false);
    }
  });

  it("still returns the canonical response when global fetch throws on any call", async () => {
    vi.resetModules();
    const fetchStub = vi.fn(() => {
      throw new Error("network access is forbidden for /health");
    });
    vi.stubGlobal("fetch", fetchStub);
    const route = await import("../route");
    const response = await route.GET();
    const rawBody = await readRawBody(response);
    expectCanonicalResponse(response, rawBody);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("writes zero stdout/stderr and console output while handling the request", async () => {
    vi.resetModules();
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const consoleSpies = (["log", "info", "warn", "error", "debug", "trace"] as const).map(
      (method) => vi.spyOn(console, method).mockImplementation(() => undefined)
    );
    const route = await import("../route");
    const response = await route.GET();
    const rawBody = await readRawBody(response);
    expectCanonicalResponse(response, rawBody);
    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(stderrSpy).not.toHaveBeenCalled();
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("exports only GET and defines no non-GET handler or failure diagnostic payload", () => {
    expect(Object.keys(healthRoute)).toEqual(["GET"]);
    expect(typeof healthRoute.GET).toBe("function");
    for (const method of NON_GET_METHODS) {
      expect(method in healthRoute).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(healthRoute, method)).toBe(false);
    }
  });
});
