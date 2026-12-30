import { readFileSync } from "node:fs";
import { ERROR_CODES } from "@lumora/core/contracts";
import { describe, expect, it, vi } from "vitest";
// prettier-ignore
import { EVENT_REGISTRY, LOG_EVENTS, LOG_REJECTION_CODES, PAGE_ROUTE_TEMPLATES, ROUTE_TEMPLATES, isSensitiveKey, type LogRejectionCode } from "../log-schema";
import { validateLogEvent } from "../validate-log-event";
// prettier-ignore
const TS = "2026-01-02T03:04:05.678Z", ID = "123e4567-e89b-42d3-a456-426614174000", ID2 = "f47ac10b-58cc-4372-a567-0e02b2c3d479", completed = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ timestamp: TS, level: "info", event: "http.request.completed", request_id: ID, route: "/products/[slug]", http_method: "GET", status_code: 200, duration_ms: 12.5, ...over }), unhandled = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...completed(), event: "http.request.unhandled", level: "error", status_code: 500, error_code: "UNHANDLED_REQUEST", ...over }), startup = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ timestamp: TS, level: "error", event: "app.startup.failed", error_code: "APP_STARTUP_FAILED", ...over }), rejected = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ timestamp: TS, level: "error", event: "logging.schema_rejected", error_code: "LOG_SCHEMA_REJECTED", ...over }), omit = (obj: Record<string, unknown>, ...keys: string[]): Record<string, unknown> => { const out = { ...obj }; for (const key of keys) delete out[key]; return out; };
const pageCompleted = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  timestamp: TS,
  level: "info",
  event: "page.render.completed",
  route: "/[locale]/products/[slug]",
  duration_ms: 2.5,
  ...over
});
const pageFailed = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  timestamp: TS,
  level: "error",
  event: "page.render.failed",
  route: "/[locale]/products/[slug]",
  duration_ms: 2.5,
  error_code: "PAGE_RENDER_FAILED",
  ...over
});
// prettier-ignore
function expectReject(input: unknown, code: LogRejectionCode): void { const result = validateLogEvent(input); expect(result.ok).toBe(false); if (result.ok) throw new Error("expected rejection"); expect(result.code).toBe(code); expect(LOG_REJECTION_CODES).toContain(result.code); expect(Object.keys(result).sort()).toEqual(["code", "ok"]); }
// prettier-ignore
function expectOk(input: Record<string, unknown>): Record<string, unknown> { const result = validateLogEvent(input); expect(result.ok).toBe(true); if (!result.ok) throw new Error(`rejected ${result.code}`); expect(result.value).toEqual(input); expect(result.value).not.toBe(input); return result.value as unknown as Record<string, unknown>; }
// prettier-ignore
describe("validateLogEvent valid events", () => {
  it("accepts every event and preserves only allowed fields", () => {
    const full = completed({ status_code: 500, level: "error", error_code: "INTERNAL_ERROR", correlation_id: ID2, component: "health" });
    const min = completed();
    for (const obj of [full, min, unhandled(), unhandled({ correlation_id: ID2, component: "web" }), startup(), startup({ correlation_id: ID2, component: "web" }), pageCompleted(), pageFailed(), rejected()]) expectOk(obj);
    const value = expectOk(min);
    expect(Object.keys(value).sort()).toEqual(["duration_ms", "event", "http_method", "level", "request_id", "route", "status_code", "timestamp"]);
    expect("correlation_id" in value).toBe(false); expect("component" in value).toBe(false); expect("error_code" in value).toBe(false);
  });
  it("enforces the status/level matrix, route whitelist, durations, methods, and core codes", () => {
    const matrix: Array<[number, string]> = [[100, "info"], [199, "info"], [200, "info"], [204, "info"], [302, "info"], [399, "info"], [400, "warn"], [404, "warn"], [499, "warn"], [500, "error"], [599, "error"]];
    for (const [status, level] of matrix) {
      expectOk(completed({ status_code: status, level, ...(status >= 400 ? { error_code: "BAD_REQUEST" } : {}) }));
      if (status >= 400) expectOk(completed({ status_code: status, level }));
    }
    for (const route of ROUTE_TEMPLATES) expectOk(completed(route === "/*" ? { route, status_code: 404, level: "warn" } : { route }));
    for (const code of ERROR_CODES) expectOk(completed({ status_code: 500, level: "error", error_code: code }));
    expectOk(completed({ duration_ms: 0 })); expectOk(completed({ duration_ms: 0.125 })); expectOk(completed({ duration_ms: 1e12 }));
    expectOk(completed({ http_method: "OTHER" })); expectOk(unhandled({ route: "/*" })); expectOk(completed({ route: "/health", component: "health" }));
  });
  it("does not mutate or alias frozen input", () => {
    const input = Object.freeze(completed({ correlation_id: ID2, component: "health" }));
    const snapshot = JSON.stringify(input);
    const value = expectOk(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(value).not.toBe(input);
  });
});
// prettier-ignore
describe("validateLogEvent rejections", () => {
  it("rejects invalid input shapes and keys", () => {
    class Box { readonly value = 1; }
    for (const input of [null, undefined, [], new Date(), new Error("x"), new Box(), "str", 1, true, Object.create({ a: 1 })]) expectReject(input, "INVALID_INPUT");
    expectReject(completed({ extra: 1 }), "UNKNOWN_KEY");
    expectReject({ ...completed(), [Symbol("extra")]: 1 }, "UNKNOWN_KEY");
    for (const key of ["Email", "userEmail", "x-auth-token", "API_KEY", "Set-Cookie", "Authorization", "dsn", "payment_card", "passwordHash", "e\uFF4Dail"]) {
      expectReject({ ...completed(), [key]: "SYNTHETIC_TOKEN_SENTINEL" }, "SENSITIVE_KEY");
    }
    expect(isSensitiveKey("e\uFF4Dail")).toBe(true); expect(isSensitiveKey("route")).toBe(false);
  });
  it("rejects event, allowed-field, and missing-field violations", () => {
    for (const event of ["http.request.foo", "HTTP.REQUEST.COMPLETED", "unknown.event", ""]) expectReject(completed({ event }), "UNREGISTERED_EVENT");
    expectReject(startup({ request_id: ID }), "FIELD_NOT_ALLOWED_FOR_EVENT");
    expectReject(startup({ route: "/" }), "FIELD_NOT_ALLOWED_FOR_EVENT");
    expectReject(rejected({ correlation_id: ID2 }), "FIELD_NOT_ALLOWED_FOR_EVENT");
    expectReject(rejected({ component: "web" }), "FIELD_NOT_ALLOWED_FOR_EVENT");
    const bases: Record<string, Record<string, unknown>> = { "http.request.completed": completed({ status_code: 400, level: "warn", error_code: "BAD_REQUEST" }), "http.request.unhandled": unhandled(), "app.startup.failed": startup(), "page.render.completed": pageCompleted(), "page.render.failed": pageFailed(), "logging.schema_rejected": rejected() };
    for (const event of LOG_EVENTS) { const base = bases[event] ?? {}; for (const field of EVENT_REGISTRY[event].required) expectReject(omit(base, field), "MISSING_REQUIRED_FIELD"); }
    expectReject(omit(completed(), "event"), "MISSING_REQUIRED_FIELD");
  });
  it("rejects nested objects, arrays, and wrong types for every field", () => {
    const stringFields = ["timestamp", "level", "event", "request_id", "route", "http_method", "error_code", "component", "correlation_id"];
    const numberFields = ["status_code", "duration_ms"];
    const base = completed({ status_code: 500, level: "error", error_code: "INTERNAL_ERROR", component: "web", correlation_id: ID2 });
    for (const field of [...stringFields, ...numberFields]) {
      expectReject({ ...base, [field]: [] }, "ARRAY_NOT_ALLOWED");
      expectReject({ ...base, [field]: {} }, "NESTED_OBJECT");
    }
    for (const field of stringFields) for (const bad of [123, true, null, undefined]) expectReject({ ...base, [field]: bad }, "INVALID_FIELD_TYPE");
    for (const field of numberFields) for (const bad of ["123", true, null, undefined]) expectReject({ ...base, [field]: bad }, "INVALID_FIELD_TYPE");
  });
  it("rejects control characters and overlong strings in every string field", () => {
    const fields = ["timestamp", "level", "event", "request_id", "route", "http_method", "error_code", "component", "correlation_id"];
    const base = completed({ status_code: 500, level: "error", error_code: "INTERNAL_ERROR", component: "web", correlation_id: ID2 });
    const controls = ["\n", "\r", "\t", "\u0000", "\u2028", "\u2029", "\u007f", "\u0085"];
    for (const field of fields) {
      for (const ch of controls) expectReject({ ...base, [field]: `${String(base[field])}${ch}` }, "CONTROL_CHARACTER");
      expectReject({ ...base, [field]: "a".repeat(129) }, "STRING_TOO_LONG");
    }
  });
  it("rejects invalid timestamps, levels, ids, routes, methods, and numbers", () => {
    const badTimestamps = ["2026-02-30T00:00:00.000Z", "2026-04-31T00:00:00.000Z", "2026-01-01T24:00:00.000Z", "2026-06-30T23:59:60.000Z", "2026-01-01T00:00:00.000+00:00", "2026-01-01T00:00:00.000z", "2026-01-01T00:00:00Z", "2026-01-01T00:00:00.0000Z", "2026-01-01 00:00:00.000Z", "not-a-date", "2025-02-29T00:00:00.000Z"];
    for (const timestamp of badTimestamps) expectReject(completed({ timestamp }), "INVALID_TIMESTAMP");
    for (const level of ["trace", "INFO", "Debug", "", "info "]) expectReject(completed({ level }), "INVALID_LEVEL");
    const badIds = ["123e4567-e89b-12d3-a456-426614174000", "123e4567-e89b-42d3-c456-426614174000", "123E4567-E89B-42D3-A456-426614174000", "123e4567-e89b-42d3-a456-42661417400", "123e4567-e89b-42d3-a456-4266141740000", "sentinel.person@example.invalid", "x-request-id-header", " 123e4567-e89b-42d3-a456-426614174000", "123e4567-e89b-42d3-a456-426614174000 ", "123e4567-e89b-52d3-a456-426614174000"];
    for (const id of badIds) { expectReject(completed({ request_id: id }), "INVALID_ID"); expectReject(completed({ correlation_id: id }), "INVALID_ID"); }
    for (const route of ["/products/blue-shirt", "/products?x=1", "https://example.invalid/products", "/products%2Fslug", "/admin", "/products/", "/products//", ""]) expectReject(completed({ route }), "INVALID_ROUTE");
    expectReject(completed({ route: "/*", status_code: 200 }), "INVALID_ROUTE");
    for (const http_method of ["get", "Put", "PUT", "OTHER ", ""]) expectReject(completed({ http_method }), "INVALID_HTTP_METHOD");
    for (const status_code of [99, 600, 0, -1, 200.5, NaN, Infinity, -Infinity]) expectReject(completed({ status_code }), "INVALID_STATUS_CODE");
    for (const duration_ms of [-1, -0.5, NaN, Infinity, -Infinity]) expectReject(completed({ duration_ms }), "INVALID_DURATION_MS");
  });
  it("rejects invalid error codes, components, and disallowed combinations", () => {
    for (const error_code of ["raw exception message", "Error: stack", "SELECT * FROM users", "SYNTHETIC_DSN_SENTINEL", "", "UNKNOWN_CODE", "unhandled_request", "INTERNAL_ERROR "]) expectReject(completed({ status_code: 500, level: "error", error_code }), "INVALID_ERROR_CODE");
    for (const component of ["api", "server", "Web", "health ", ""]) expectReject(completed({ component }), "INVALID_COMPONENT");
    expectReject(startup({ component: "health" }), "INVALID_COMPONENT");
    for (const code of ["INTERNAL_ERROR", "BAD_REQUEST", "UNHANDLED_REQUEST", "LOG_SCHEMA_REJECTED"]) expectReject(startup({ error_code: code }), "ERROR_CODE_NOT_ALLOWED");
    for (const code of ["INTERNAL_ERROR", "BAD_REQUEST", "UNHANDLED_REQUEST", "APP_STARTUP_FAILED"]) expectReject(rejected({ error_code: code }), "ERROR_CODE_NOT_ALLOWED");
    for (const code of ["INTERNAL_ERROR", "APP_STARTUP_FAILED", "LOG_SCHEMA_REJECTED"]) expectReject(unhandled({ error_code: code }), "ERROR_CODE_NOT_ALLOWED");
    for (const status of [100, 200, 302, 399]) expectReject(completed({ status_code: status, level: "info", error_code: "INTERNAL_ERROR" }), "ERROR_CODE_NOT_ALLOWED");
    for (const code of ["UNHANDLED_REQUEST", "APP_STARTUP_FAILED", "LOG_SCHEMA_REJECTED"]) expectReject(completed({ status_code: 500, level: "error", error_code: code }), "ERROR_CODE_NOT_ALLOWED");
  });
  it("rejects every level mismatch without deriving", () => {
    const cases: Array<[Record<string, unknown>, LogRejectionCode]> = [
      [completed({ status_code: 100, level: "warn" }), "LEVEL_MISMATCH"], [completed({ status_code: 200, level: "warn" }), "LEVEL_MISMATCH"], [completed({ status_code: 302, level: "error" }), "LEVEL_MISMATCH"], [completed({ status_code: 400, level: "info" }), "LEVEL_MISMATCH"], [completed({ status_code: 499, level: "error" }), "LEVEL_MISMATCH"], [completed({ status_code: 500, level: "warn" }), "LEVEL_MISMATCH"], [completed({ status_code: 599, level: "info" }), "LEVEL_MISMATCH"], [completed({ status_code: 200, level: "debug" }), "LEVEL_MISMATCH"],
      [unhandled({ level: "info" }), "LEVEL_MISMATCH"], [unhandled({ level: "warn" }), "LEVEL_MISMATCH"], [unhandled({ level: "debug" }), "LEVEL_MISMATCH"], [startup({ level: "info" }), "LEVEL_MISMATCH"], [startup({ level: "warn" }), "LEVEL_MISMATCH"], [startup({ level: "debug" }), "LEVEL_MISMATCH"], [rejected({ level: "info" }), "LEVEL_MISMATCH"], [rejected({ level: "warn" }), "LEVEL_MISMATCH"], [rejected({ level: "debug" }), "LEVEL_MISMATCH"]
    ];
    for (const [input, code] of cases) expectReject(input, code);
  });
});
// prettier-ignore
describe("page lifecycle events", () => {
  it("accepts every page route template for completed and failed", () => {
    expect(PAGE_ROUTE_TEMPLATES).toHaveLength(15);
    for (const route of PAGE_ROUTE_TEMPLATES) {
      expectOk(pageCompleted({ route }));
      expectOk(pageFailed({ route }));
    }
    const rejectedRoutes = [
      "/en",
      "/en/products/x",
      "/en/products/blue-shirt?utm=1",
      "/products/[slug]",
      "/[locale]/products/blue-shirt",
      "/[locale]/products/[slug]?q=1",
      "/[locale]/collections/foo",
      "/[locale]/legal/unknown",
      "https://example.invalid/en",
      "/*",
      "/health"
    ];
    for (const route of rejectedRoutes) {
      expectReject(pageCompleted({ route }), "INVALID_ROUTE");
      expectReject(pageFailed({ route }), "INVALID_ROUTE");
    }
  });
  it("enforces the page level and error-code matrix", () => {
    for (const level of ["warn", "error", "debug"]) {
      expectReject(pageCompleted({ level }), "LEVEL_MISMATCH");
    }
    for (const level of ["info", "warn", "debug"]) {
      expectReject(pageFailed({ level }), "LEVEL_MISMATCH");
    }
    expectReject(pageCompleted({ error_code: "PAGE_RENDER_FAILED" }), "FIELD_NOT_ALLOWED_FOR_EVENT");
    expectReject(pageCompleted({ error_code: "INTERNAL_ERROR" }), "FIELD_NOT_ALLOWED_FOR_EVENT");
    const missing = pageFailed();
    delete missing.error_code;
    expectReject(missing, "MISSING_REQUIRED_FIELD");
    for (const error_code of ["UNHANDLED_REQUEST", "APP_STARTUP_FAILED", "LOG_SCHEMA_REJECTED"]) {
      expectReject(pageFailed({ error_code }), "ERROR_CODE_NOT_ALLOWED");
    }
    expectReject(pageFailed({ error_code: "INTERNAL_ERROR" }), "ERROR_CODE_NOT_ALLOWED");
    expectReject(pageFailed({ error_code: "raw exception sentinel" }), "INVALID_ERROR_CODE");
  });
  it("rejects request, correlation, component and unknown fields", () => {
    const fields: Array<[string, unknown, LogRejectionCode]> = [
      ["request_id", ID, "FIELD_NOT_ALLOWED_FOR_EVENT"],
      ["http_method", "GET", "FIELD_NOT_ALLOWED_FOR_EVENT"],
      ["status_code", 500, "FIELD_NOT_ALLOWED_FOR_EVENT"],
      ["correlation_id", ID2, "FIELD_NOT_ALLOWED_FOR_EVENT"],
      ["component", "web", "FIELD_NOT_ALLOWED_FOR_EVENT"],
      ["slug", "blue-shirt", "UNKNOWN_KEY"],
      ["params", { locale: "en" }, "UNKNOWN_KEY"],
      ["Email", "sentinel.person@example.invalid", "SENSITIVE_KEY"]
    ];
    for (const [field, value, code] of fields) {
      expectReject({ ...pageCompleted(), [field]: value }, code);
      expectReject({ ...pageFailed(), [field]: value }, code);
    }
  });
  it("rejects invalid page durations, control characters and overlong values", () => {
    for (const duration_ms of [-1, -0.5, NaN, Infinity, -Infinity]) {
      expectReject(pageCompleted({ duration_ms }), "INVALID_DURATION_MS");
      expectReject(pageFailed({ duration_ms }), "INVALID_DURATION_MS");
    }
    for (const duration_ms of ["1", true, null, undefined]) {
      expectReject(pageCompleted({ duration_ms }), "INVALID_FIELD_TYPE");
      expectReject(pageFailed({ duration_ms }), "INVALID_FIELD_TYPE");
    }
    expectReject(pageCompleted({ duration_ms: [] }), "ARRAY_NOT_ALLOWED");
    expectReject(pageFailed({ duration_ms: {} }), "NESTED_OBJECT");
    const commonFields = ["route", "timestamp", "level", "event"];
    const failedFields = [...commonFields, "error_code"];
    const controls = ["\n", "\r", "\t", "\u0000", "\u2028", "\u2029", "\u007f", "\u0085"];
    for (const field of commonFields) {
      expectReject(pageCompleted({ [field]: "a".repeat(129) }), "STRING_TOO_LONG");
    }
    for (const field of failedFields) {
      const base = field === "error_code" ? String(pageFailed()[field]) : "ok";
      for (const ch of controls) {
        expectReject(pageFailed({ [field]: `${base}${ch}` }), "CONTROL_CHARACTER");
      }
      expectReject(pageFailed({ [field]: "a".repeat(129) }), "STRING_TOO_LONG");
    }
    for (const field of ["route", "timestamp", "level"]) {
      for (const ch of controls) {
        expectReject(pageCompleted({ [field]: `/[locale]${ch}` }), "CONTROL_CHARACTER");
      }
    }
    for (const timestamp of ["not-a-date", "2026-02-30T00:00:00.000Z", "2026-01-01T00:00:00Z"]) {
      expectReject(pageCompleted({ timestamp }), "INVALID_TIMESTAMP");
      expectReject(pageFailed({ timestamp }), "INVALID_TIMESTAMP");
    }
  });
  it("never echoes page sentinels and reports only fixed rejection codes", () => {
    const sentinels = [
      "sentinel.person@example.invalid",
      "T407_PAGE_ROUTE_SENTINEL",
      "SYNTHETIC_EXCEPTION_MESSAGE_SENTINEL"
    ];
    for (const sentinel of sentinels) {
      const inputs: unknown[] = [
        pageCompleted({ route: sentinel }),
        pageFailed({ route: sentinel }),
        pageFailed({ error_code: sentinel }),
        { ...pageCompleted(), Email: sentinel },
        { ...pageFailed(), [sentinel]: "x" },
        pageCompleted({ route: `/[locale]/products/${sentinel}?q=${sentinel}` })
      ];
      for (const input of inputs) {
        const result = validateLogEvent(input);
        expect(result.ok).toBe(false);
        expect(Object.keys(result).sort()).toEqual(["code", "ok"]);
        expect(JSON.stringify(result)).not.toContain(sentinel);
        if (!result.ok) expect(result.code).not.toContain(sentinel);
      }
    }
  });
});
describe("validateLogEvent safety", () => {
  it("never echoes synthetic sentinels in rejection results", () => {
    const sentinels = [
      "sentinel.person@example.invalid",
      "SYNTHETIC_COOKIE_SENTINEL",
      "SYNTHETIC_AUTHORIZATION_SENTINEL",
      "SYNTHETIC_TOKEN_SENTINEL",
      "SYNTHETIC_DSN_SENTINEL",
      "SYNTHETIC_EXCEPTION_MESSAGE_SENTINEL"
    ];
    for (const sentinel of sentinels) {
      const inputs: unknown[] = [
        { ...completed(), Email: sentinel },
        { ...completed(), [sentinel]: "x" },
        completed({ request_id: sentinel }),
        completed({ route: sentinel }),
        completed({ event: sentinel }),
        completed({ level: sentinel }),
        completed({ http_method: sentinel }),
        completed({ timestamp: sentinel }),
        completed({ status_code: 500, level: "error", error_code: sentinel }),
        completed({ component: sentinel }),
        completed({ correlation_id: sentinel })
      ];
      for (const input of inputs) {
        const result = validateLogEvent(input);
        expect(result.ok).toBe(false);
        expect(Object.keys(result).sort()).toEqual(["code", "ok"]);
        expect(JSON.stringify(result)).not.toContain(sentinel);
        if (!result.ok) expect(result.code).not.toContain(sentinel);
      }
    }
  });
  it("performs no output or network calls", () => {
    const spies = [
      vi.spyOn(globalThis, "fetch"),
      vi.spyOn(console, "log"),
      vi.spyOn(console, "info"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "error"),
      vi.spyOn(console, "debug"),
      vi.spyOn(process.stdout, "write"),
      vi.spyOn(process.stderr, "write")
    ];
    try {
      for (const input of [
        completed(),
        unhandled(),
        startup(),
        rejected(),
        null,
        completed({ route: "/products/blue-shirt" }),
        { ...completed(), Email: "sentinel.person@example.invalid" },
        completed({ event: "unknown.event" })
      ])
        validateLogEvent(input);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
  it("production files have no network, output, or emitter surface", () => {
    const schema = readFileSync(new URL("../log-schema.ts", import.meta.url), "utf8");
    const validator = readFileSync(new URL("../validate-log-event.ts", import.meta.url), "utf8");
    for (const source of [schema, validator]) {
      expect(source).not.toMatch(
        /from\s+["'](?:node:)?(?:http|https|http2|net|tls|dns|undici)["']/
      );
      expect(source).not.toMatch(/\b(fetch|WebSocket|XMLHttpRequest|console|process)\b/);
      expect(source).not.toMatch(
        /\b(emitter|serializer|sink|stdout|stderr|fallback|randomUUID|generateRequestId|normalizeRoute)\b/i
      );
      expect(source).not.toContain("JSON.stringify");
      expect(source).not.toMatch(/export\s+default/);
    }
    expect(validator).not.toMatch(/\bany\b/);
    expect(validator.match(/export\s+(?:function|const|let|var|class)\s+\w+/g)).toEqual([
      "export function validateLogEvent"
    ]);
  });
});
