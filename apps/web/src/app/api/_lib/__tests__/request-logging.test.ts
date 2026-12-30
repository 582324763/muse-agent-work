import { readFileSync } from "node:fs";
import { NextResponse } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import type { ErrorCode } from "@lumora/core/contracts";
import { DomainError } from "@lumora/core/server";
import { createLogEmitter, type EmitLogEvent } from "../../../../lib/observability/log-emitter";
import type { LogSink } from "../../../../lib/observability/stdout-log-sink";
import { runRoute, type W2RouteContext } from "../http";
import { startRequestLog, type RequestLogHandle, type RequestLogRoute } from "../request-logging";
const ID = "123e4567-e89b-42d3-a456-426614174000";
const ROUTE = { method: "GET", path: "/api/products" } as const satisfies RequestLogRoute;
const KB = "timestamp,level,event,request_id,route,http_method,status_code,duration_ms";
const KE = `${KB},error_code`;
const KR = "timestamp,level,event,error_code";
const REJECTED_ROW = '["error","logging.schema_rejected","LOG_SCHEMA_REJECTED"]';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SENT = "T407_SENTINEL_HELPER_9f3a7c2e1b4d5a6f";
const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;
const TIMERS = ["setTimeout", "setInterval", "setImmediate", "queueMicrotask"] as const;
type Rec = Record<string, unknown>;
const capture = () => {
  const lines: string[] = [];
  const sink: LogSink = { write: (line) => (lines.push(line), "written") };
  return { lines, emit: createLogEmitter({ sink }) };
};
const start = (emit: EmitLogEvent, now: () => number = () => 0) =>
  startRequestLog(ROUTE, { emit, now, newId: () => ID });
const parse = (line: string): Rec => {
  expect(line.endsWith("\n")).toBe(true);
  expect(line.slice(0, -1)).not.toMatch(/[\r\n]/);
  return JSON.parse(line) as Rec;
};
const fields = (rec: Rec, ks: string[]): string => JSON.stringify(ks.map((k) => rec[k] ?? null));
const keys = (rec: Rec): string => Object.keys(rec).join(",");
const row = (rec: Rec): string =>
  fields(rec, ["level", "event", "status_code", "error_code", "route", "http_method"]);
const emitOne = (call: (handle: RequestLogHandle) => void, now?: () => number): Rec => {
  const { lines, emit } = capture();
  call(start(emit, now));
  expect(lines).toHaveLength(1);
  return parse(lines[0]!);
};
const spyStdout = (ret: () => boolean = () => true): string[] => {
  const lines: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    const line = typeof chunk === "string" ? chunk : String(chunk);
    lines.push(line);
    return ret();
  }) as never);
  return lines;
};
const noop = () => undefined;
const quiet = () => {
  const out = spyStdout();
  const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const consoles = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(noop));
  const check = (): void => {
    expect(err).not.toHaveBeenCalled();
    for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
    expect(out.join("")).not.toContain(SENT);
  };
  return { out, check };
};
const raise = (error: unknown): never => {
  throw error;
};
afterEach(() => (vi.restoreAllMocks(), vi.unstubAllGlobals()));
it("maps status to level with exact keys, field order and error_code", () => {
  const raw =
    "200 info,302 info,400 warn BAD_REQUEST,422 warn VALIDATION_ERROR,500 error INTERNAL_ERROR";
  for (const item of raw.split(",")) {
    const [status, level, code] = item.split(" ");
    const rec = emitOne((h) => h.completed(Number(status), code as ErrorCode | undefined));
    expect(keys(rec)).toBe(code ? KE : KB);
    const want = JSON.stringify([level, "http.request.completed", Number(status), code ?? null]);
    expect(fields(rec, ["level", "event", "status_code", "error_code"])).toBe(want);
    expect(rec.timestamp).toMatch(TS);
  }
});
it("emits unhandled as error with UNHANDLED_REQUEST and the actual status", () => {
  const rec = emitOne((h) => h.unhandled(503));
  expect(keys(rec)).toBe(KE);
  const want = '["error","http.request.unhandled",503,"UNHANDLED_REQUEST"]';
  expect(fields(rec, ["level", "event", "status_code", "error_code"])).toBe(want);
});
it("times from handle start with 0.001 ms rounding and clamps zero or negative drift", () => {
  const cases = "10:10:0,10:5:0,100:112.3456:12.346,0:0.0014:0.001,0:0.0015:0.002".split(",");
  for (const item of cases) {
    const [from, to, want] = item.split(":").map(Number);
    let calls = 0;
    const clock = (): number => (calls++ === 0 ? from! : to!);
    const rec = emitOne((h) => h.completed(200), clock);
    expect(rec.duration_ms).toBe(want);
  }
});
it("fails closed to a fixed rejection event for non-finite duration", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const clock = (): number => bad;
    const rec = emitOne((h) => h.completed(200), clock);
    expect(keys(rec)).toBe(KR);
    expect(fields(rec, ["level", "event", "error_code"])).toBe(REJECTED_ROW);
  }
});
it("uses randomUUID: 256 identical requests yield unique lowercase UUID v4 ids", () => {
  const { lines, emit } = capture();
  for (let i = 0; i < 256; i += 1) startRequestLog(ROUTE, { emit, now: () => 0 }).completed(200);
  const ids = lines.map((line) => parse(line).request_id as string);
  expect([ids.length, new Set(ids).size]).toEqual([256, 256]);
  for (const id of ids) expect(id).toMatch(UUID);
});
it("emits at most once across repeated completed/unhandled calls", () => {
  for (const first of ["completed", "unhandled"] as const) {
    const { lines, emit } = capture();
    const handle = start(emit);
    if (first === "completed") handle.completed(200);
    else handle.unhandled(500);
    handle.completed(200);
    handle.unhandled(500);
    expect([lines.length, parse(lines[0]!).event]).toEqual([1, `http.request.${first}`]);
  }
});
it("absorbs throwing emitter, id and clock factories without stdout/stderr/console leaks", () => {
  const { out, check } = quiet();
  const { lines, emit } = capture();
  const boom = new Error(`emitter ${SENT}`);
  const throwing: EmitLogEvent = () => raise(boom);
  expect(() => start(throwing).completed(200)).not.toThrow();
  expect(() => start(throwing).unhandled(500)).not.toThrow();
  const noId = startRequestLog(ROUTE, { emit, now: () => 0, newId: () => raise(boom) });
  expect(() => noId.completed(200)).not.toThrow();
  expect(() => noId.unhandled(500)).not.toThrow();
  const noClock = startRequestLog(ROUTE, { emit, now: () => raise(boom), newId: () => ID });
  expect(() => noClock.completed(200)).not.toThrow();
  let calls = 0;
  const clock = (): number => (calls++ > 0 ? raise(boom) : 1);
  const badEnd = startRequestLog(ROUTE, { emit, now: clock, newId: () => ID });
  expect(() => badEnd.completed(200)).not.toThrow();
  expect([lines.length, out.length]).toEqual([0, 0]);
  check();
});
it("rejects invalid template/status/duration via the real emitter without echoing sentinels", () => {
  const { out, check } = quiet();
  const before = process.stdout.listenerCount("drain");
  const sp = ["on", "once", "addListener"].map((n) => vi.spyOn(process.stdout, n as "on"));
  const tp = TIMERS.map((n) => vi.spyOn(globalThis, n as "setTimeout"));
  const forbidden = (): never => raise(new Error("network forbidden"));
  const net = vi.fn(forbidden);
  vi.stubGlobal("fetch", net);
  vi.stubGlobal("WebSocket", net);
  vi.stubGlobal("XMLHttpRequest", net);
  const bad = { method: "GET", path: `/api/products?probe=${SENT}` } as unknown as RequestLogRoute;
  const opts = { now: () => 0, newId: () => ID };
  let n = 0;
  const finiteClock = (): number => (n++ === 0 ? 0 : Number.NaN);
  const runs: Array<() => unknown> = [
    () => startRequestLog(bad, opts).completed(200),
    () => startRequestLog(ROUTE, opts).completed(99),
    () => startRequestLog(ROUTE, opts).completed(600),
    () => startRequestLog(ROUTE, opts).unhandled(99),
    () => startRequestLog(ROUTE, { ...opts, now: finiteClock }).completed(200)
  ];
  for (const [index, run] of runs.entries()) {
    expect(run()).toBeUndefined();
    expect(out).toHaveLength(index + 1);
    const raw = out[index]!;
    expect(keys(parse(raw))).toBe(KR);
    expect(fields(parse(raw), ["level", "event", "error_code"])).toBe(REJECTED_ROW);
    for (const leak of [SENT, "probe", "/api/products"]) expect(raw).not.toContain(leak);
  }
  for (const spy of [...sp, ...tp]) expect(spy).not.toHaveBeenCalled();
  expect(process.stdout.listenerCount("drain")).toBe(before);
  expect(net).not.toHaveBeenCalled();
  check();
});
it("imports only allowed modules and has no console/stderr/network/timer/dynamic loading", () => {
  const src = readFileSync(new URL("../request-logging.ts", import.meta.url), "utf8");
  const specs = [...src.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].map((m) => m[1]).sort();
  const allowed =
    "../../../lib/observability/log-emitter,../../../lib/observability/log-schema,@lumora/core/contracts,node:crypto,node:perf_hooks";
  expect(specs.join(",")).toBe(allowed);
  expect(src).not.toMatch(
    /console|stderr|process\.|import\s*\(|require\s*\(|\bfetch\b|WebSocket|XMLHttpRequest|Math\.random|setTimeout|setInterval|setImmediate|queueMicrotask|drain|undici/
  );
});
const route: W2RouteContext = ROUTE;
const postCart: W2RouteContext = { method: "POST", path: "/api/cart/items" };
const req = (headers?: Record<string, string>) =>
  new Request("https://api.invalid/api/products", headers ? { headers } : undefined);
const postReq = () => new Request("https://api.invalid/api/cart/items", { method: "POST" });
const rets: Array<() => boolean> = [() => true, () => false, () => boom(`sink ${SENT}`)];
const boom = (message: string): never => raise(new Error(message));
const fail = (code: ErrorCode, options?: ConstructorParameters<typeof DomainError>[1]): never =>
  raise(new DomainError(code, options));
it("logs completed for data, direct Response and handled DomainError; unhandled only for unknown errors", async () => {
  const lines = spyStdout();
  expect((await runRoute(req(), route, () => ({ items: [] }))).status).toBe(200);
  const direct = new Response("missing", { status: 404 });
  expect(await runRoute(req(), route, () => direct)).toBe(direct);
  expect((await runRoute(req(), route, () => fail("VALIDATION_ERROR"))).status).toBe(422);
  expect((await runRoute(req(), route, () => fail("FORBIDDEN"))).status).toBe(500);
  const unknown = await runRoute(req(), route, () => boom(`db down ${SENT}`));
  expect(unknown.status).toBe(500);
  expect(await unknown.json()).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
  expect(lines.map((line) => row(parse(line)))).toEqual([
    '["info","http.request.completed",200,null,"/api/products","GET"]',
    '["warn","http.request.completed",404,null,"/api/products","GET"]',
    '["warn","http.request.completed",422,"VALIDATION_ERROR","/api/products","GET"]',
    '["error","http.request.completed",500,"INTERNAL_ERROR","/api/products","GET"]',
    '["error","http.request.unhandled",500,"UNHANDLED_REQUEST","/api/products","GET"]'
  ]);
  for (const line of lines) {
    const rec = parse(line);
    expect(rec.request_id).toMatch(UUID);
    expect(rec.timestamp).toMatch(TS);
    expect(typeof rec.duration_ms).toBe("number");
    expect(keys(rec)).toBe(rec.error_code === undefined ? KB : KE);
  }
  expect(lines.join("")).not.toContain(SENT);
});
it("never reuses inbound x-request-id for log request_id while keeping the response contract", async () => {
  const lines = spyStdout();
  const inbound = "client-id-123";
  for (let i = 0; i < 2; i += 1) {
    const res = await runRoute(req({ "x-request-id": inbound }), route, () => fail("BAD_REQUEST"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect([body.error.code, body.error.requestId]).toEqual(["BAD_REQUEST", inbound]);
  }
  const ids = lines.map((line) => parse(line).request_id as string);
  expect([ids.length, ids[0] === ids[1], ids.includes(inbound)]).toEqual([2, false, false]);
  for (const id of ids) expect(id).toMatch(UUID);
});
it("keeps responses byte-identical and identity-stable across stdout outcomes", async () => {
  const options = { fieldErrors: { page: ["bad"] } };
  const goldens: string[] = [];
  for (const ret of rets) {
    const lines = spyStdout(ret);
    const snaps: string[] = [];
    const original = NextResponse.json({ ok: true }, { status: 201 });
    original.cookies.set("lumora_cart_token", "token-abc", { httpOnly: true, path: "/" });
    const ok = await runRoute(postReq(), postCart, () => original);
    expect([ok === original, original.bodyUsed, lines.length]).toEqual([true, false, 1]);
    const errReq = req({ "x-request-id": "fixed" });
    const err = await runRoute(errReq, route, () => fail("VALIDATION_ERROR", options));
    expect(lines).toHaveLength(2);
    for (const res of [ok, err]) {
      const body = new Uint8Array(await res.arrayBuffer());
      const headers = [...res.headers.entries()].map(([k, v]) => `${k}:${v}`).sort();
      snaps.push(JSON.stringify([res.status, Array.from(body), headers]));
    }
    expect(snaps[0]).toContain("lumora_cart_token=token-abc");
    if (goldens.length === 0) goldens.push(...snaps);
    else expect(snaps).toEqual(goldens);
    const want = [
      '["info","http.request.completed",201,null,"/api/cart/items","POST"]',
      '["warn","http.request.completed",422,"VALIDATION_ERROR","/api/products","GET"]'
    ];
    expect(lines.map((line) => row(parse(line)))).toEqual(want);
  }
});
it("preserves synthetic streaming and 302 Responses and logs only template fields", async () => {
  const lines = spyStdout();
  const stream = new Response("chunk-1").body!;
  const streaming = new Response(stream, { headers: { "content-type": "text/plain" } });
  const first = await runRoute(req(), route, () => streaming);
  expect([first === streaming, streaming.bodyUsed]).toEqual([true, false]);
  expect(streaming.headers.get("content-type")).toBe("text/plain");
  expect(await streaming.text()).toBe("chunk-1");
  const redirect = new Response(null, { status: 302, headers: { location: "/products/other" } });
  const second = await runRoute(req(), route, () => redirect);
  expect(second).toBe(redirect);
  expect(redirect.headers.get("location")).toBe("/products/other");
  expect(lines.map((line) => row(parse(line)))).toEqual([
    '["info","http.request.completed",200,null,"/api/products","GET"]',
    '["info","http.request.completed",302,null,"/api/products","GET"]'
  ]);
  for (const line of lines) {
    expect(keys(parse(line))).toBe(KB);
    expect(line).not.toContain("actual-slug");
    expect(line).not.toContain("probe");
  }
});
it("emits at most one fixed rejection event for an invalid route template without echoing it", async () => {
  const lines = spyStdout();
  const bad = { method: "GET", path: `/api/products?probe=${SENT}` } as unknown as W2RouteContext;
  const res = await runRoute(req(), bad, () => ({ ok: true }));
  expect([res.status, await res.json()]).toEqual([200, { data: { ok: true } }]);
  expect(lines).toHaveLength(1);
  expect(keys(parse(lines[0]!))).toBe(KR);
  expect(fields(parse(lines[0]!), ["level", "event", "error_code"])).toBe(REJECTED_ROW);
  for (const leak of [SENT, "probe", "/api/products"]) expect(lines[0]).not.toContain(leak);
});
