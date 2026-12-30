import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EVENT_REGISTRY, LOG_EVENTS, type LogEventName } from "../log-schema";
import { SENSITIVE_KEY_TERMS, isSensitiveKey } from "../log-schema";
import * as sinkModule from "../stdout-log-sink";
import * as emitterModule from "../log-emitter";
import { validateLogEvent } from "../validate-log-event";

const TS = "2026-02-03T04:05:06.789Z";
const ID = "123e4567-e89b-42d3-a456-426614174000";
const COMPLETED = {
  timestamp: TS,
  level: "error",
  event: "http.request.completed",
  request_id: ID,
  route: "/products/[slug]",
  http_method: "GET",
  status_code: 500,
  duration_ms: 12.5
} as const;
const ERROR_BASE = { timestamp: TS, level: "error" } as const;
const VALID: Record<LogEventName, Record<string, unknown>> = {
  "http.request.completed": {
    ...COMPLETED,
    error_code: "INTERNAL_ERROR",
    correlation_id: ID,
    component: "health"
  },
  "http.request.unhandled": {
    ...COMPLETED,
    event: "http.request.unhandled",
    error_code: "UNHANDLED_REQUEST",
    component: "web",
    correlation_id: ID
  },
  "app.startup.failed": {
    ...ERROR_BASE,
    event: "app.startup.failed",
    error_code: "APP_STARTUP_FAILED",
    component: "web",
    correlation_id: ID
  },
  "page.render.completed": {
    timestamp: TS,
    level: "info",
    event: "page.render.completed",
    route: "/[locale]/products/[slug]",
    duration_ms: 12.5
  },
  "page.render.failed": {
    timestamp: TS,
    level: "error",
    event: "page.render.failed",
    route: "/[locale]/products/[slug]",
    duration_ms: 12.5,
    error_code: "PAGE_RENDER_FAILED"
  },
  "logging.schema_rejected": {
    ...ERROR_BASE,
    event: "logging.schema_rejected",
    error_code: "LOG_SCHEMA_REJECTED"
  }
};
const FIXED = `{"timestamp":"${TS}","level":"error","event":"logging.schema_rejected","error_code":"LOG_SCHEMA_REJECTED"}\n`;
const SENT = (tag: string): string => `T407_SENTINEL_${tag}_9f3a7c2e1b4d5a6f`;

function returning(ret: unknown): { sink: sinkModule.LogSink; lines: string[] } {
  const lines: string[] = [];
  const sink: sinkModule.LogSink = {
    write: (line) => {
      lines.push(line);
      if (ret instanceof Error) throw ret;
      return ret as sinkModule.LogWriteStatus;
    }
  };
  return { sink, lines };
}

function expectRejected(input: unknown, sentinel: string): void {
  const { lines, sink } = returning("written");
  const result = emitterModule.createLogEmitter({ sink })(input);
  expect(result).toEqual({ ok: false, status: "rejected", fallback: "written" });
  expect(lines).toEqual([FIXED]);
  const raw = lines[0] as string;
  expect(new TextDecoder().decode(new TextEncoder().encode(raw))).toBe(raw);
  const leaks = [sentinel, sentinel.slice(0, 10), Buffer.from(sentinel).toString("base64")];
  leaks.push(createHash("sha256").update(sentinel).digest("hex"));
  for (const leak of leaks) expect(raw).not.toContain(leak);
}

type RecordingSink = { sink: sinkModule.LogSink; lines: string[]; write: ReturnType<typeof vi.fn> };

function recordingSink(ret: unknown, throwNonError = false): RecordingSink {
  const lines: string[] = [];
  const write = vi.fn((line: string) => {
    lines.push(line);
    if (ret instanceof Error || throwNonError) throw ret;
    return ret as sinkModule.LogWriteStatus;
  });
  return { sink: { write }, lines, write };
}

function leakForms(sentinel: string): string[] {
  const digest = createHash("sha256").update(sentinel).digest("hex");
  return [
    sentinel,
    sentinel.slice(0, 10),
    digest,
    Buffer.from(sentinel, "utf8").toString("base64"),
    Buffer.from(digest, "utf8").toString("base64")
  ];
}

function expectFixedOnSink(lines: string[], sentinel: string): void {
  expect(lines).toHaveLength(1);
  expect(lines[0]).toBe(FIXED);
  for (const leak of leakForms(sentinel)) expect(lines[0]).not.toContain(leak);
}

function expectRejectedFixed(input: unknown, sentinel: string): RecordingSink {
  const rec = recordingSink("written");
  expect(emitterModule.createLogEmitter({ sink: rec.sink })(input)).toEqual({
    ok: false,
    status: "rejected",
    fallback: "written"
  });
  expect(rec.write).toHaveBeenCalledTimes(1);
  expect(rec.write).toHaveBeenCalledWith(FIXED);
  expectFixedOnSink(rec.lines, sentinel);
  return rec;
}

function rejects(input: unknown, sentinel: string, code?: string): RecordingSink {
  if (code !== undefined) expect(validateLogEvent(input)).toEqual({ ok: false, code });
  return expectRejectedFixed(input, sentinel);
}

const diagnosticSpies: Array<{ mock: { calls: unknown[] } }> = [];

function installDiagnosticSpies(): void {
  const noop = () => undefined;
  diagnosticSpies.push(vi.spyOn(process.stderr, "write").mockImplementation((() => true) as never));
  for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
    diagnosticSpies.push(vi.spyOn(console, method).mockImplementation(noop));
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(TS) });
  installDiagnosticSpies();
});

afterEach(() => {
  try {
    for (const spy of diagnosticSpies) expect(spy).not.toHaveBeenCalled();
  } finally {
    diagnosticSpies.length = 0;
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

describe("exports and factory", () => {
  it("exposes only the contracted runtime exports and no default export", () => {
    expect(Object.keys(sinkModule).sort()).toEqual(["createStdoutSink"]);
    expect(Object.keys(emitterModule).sort()).toEqual(["createLogEmitter", "emitLogEvent"]);
    expect("default" in sinkModule || "default" in emitterModule).toBe(false);
    expect(typeof emitterModule.createLogEmitter()).toBe("function");
    const hostile = {
      get sink(): never {
        throw new Error("hostile options");
      }
    } as unknown as emitterModule.LogEmitterOptions;
    expect(typeof emitterModule.createLogEmitter(hostile)).toBe("function");
  });
});

describe("valid events", () => {
  it("emits every registered event as canonical JSON Lines bytes with registry key order", () => {
    expect(Object.keys(VALID).sort()).toEqual([...LOG_EVENTS].sort());
    for (const event of LOG_EVENTS) {
      const input = VALID[event];
      const reg = EVENT_REGISTRY[event];
      const frozen = Object.freeze({ ...input });
      const snapshot = JSON.stringify(frozen);
      const { lines, sink } = returning("written");
      const emit = emitterModule.createLogEmitter({ sink });
      expect(emit(frozen)).toEqual({ ok: true, status: "written" });
      expect(lines).toHaveLength(1);
      const line = lines[0] as string;
      const body = line.slice(0, -1);
      expect(line.endsWith("\n") && !body.includes("\n")).toBe(true);
      expect(body.includes("\r") || body.includes("\uFEFF") || body.includes("\\")).toBe(false);
      expect(/^[\x20-\x7e]+\n$/.test(line)).toBe(true);
      expect(new TextDecoder().decode(new TextEncoder().encode(line))).toBe(line);
      const parsed = JSON.parse(line) as Record<string, unknown>;
      const optional = reg.optional.filter((field) => field in input);
      expect(Object.keys(parsed)).toEqual([...reg.required, ...optional]);
      expect(Object.keys(input).sort()).toEqual([...reg.required, ...reg.optional].sort());
      expect(parsed).toEqual(input);
      expect(parsed).not.toBe(frozen);
      expect(JSON.stringify(frozen)).toBe(snapshot);
    }
  });
});

describe("rejections and no echo", () => {
  it("emits exactly one fixed line for every malformed sample without echoing sentinels", () => {
    const list: Array<[unknown, string]> = [];
    const keys = ["Email", "Cookie", "Authorization", "token", "DSN", "payment_card", "apiKey"];
    for (const key of keys) {
      const value = key === "Email" ? `${SENT(key)}@example.test` : SENT(key);
      list.push([{ ...COMPLETED, [key]: value }, SENT(key)]);
    }
    list.push([{ ...COMPLETED, [SENT("key")]: "x" }, SENT("key")]);
    list.push([{ ...COMPLETED, route: { [SENT("nested")]: SENT("nested") } }, SENT("nested")]);
    list.push([{ ...COMPLETED, route: [SENT("array")] }, SENT("array")]);
    list.push([{ ...COMPLETED, route: `/health\n${SENT("ctrl")}` }, SENT("ctrl")]);
    list.push([Object.assign(new Error(SENT("err")), { stack: SENT("err") }), SENT("err")]);
    list.push([{ ...COMPLETED, event: `http.request.${SENT("event")}` }, SENT("event")]);
    list.push([{ ...COMPLETED, level: SENT("level") }, SENT("level")]);
    list.push([{ ...COMPLETED, timestamp: SENT("ts") }, SENT("ts")]);
    for (const [input, sentinel] of list) expectRejected(input, sentinel);
    const clock = returning("written");
    const stale = { ...COMPLETED, timestamp: "2001-01-01T00:00:00.000Z", level: "bogus" };
    const emit = emitterModule.createLogEmitter({ sink: clock.sink });
    expect(emit(stale)).toEqual({ ok: false, status: "rejected", fallback: "written" });
    expect(clock.lines).toEqual([FIXED]);
    expect(FIXED).not.toContain("2001-01-01");
  });
});

describe("page lifecycle events", () => {
  it("emits canonical JSON Lines with fixed key order for page events", () => {
    const completedLine = `{"timestamp":"${TS}","level":"info","event":"page.render.completed","route":"/[locale]/products/[slug]","duration_ms":12.5}\n`;
    const failedLine = `{"timestamp":"${TS}","level":"error","event":"page.render.failed","route":"/[locale]/products/[slug]","duration_ms":12.5,"error_code":"PAGE_RENDER_FAILED"}\n`;
    const cases: Array<[LogEventName, string]> = [
      ["page.render.completed", completedLine],
      ["page.render.failed", failedLine]
    ];
    for (const [event, expected] of cases) {
      const rec = recordingSink("written");
      expect(emitterModule.createLogEmitter({ sink: rec.sink })(VALID[event])).toEqual({
        ok: true,
        status: "written"
      });
      expect(rec.lines).toEqual([expected]);
      const line = rec.lines[0] as string;
      expect(line.endsWith("\n") && !line.slice(0, -1).includes("\n")).toBe(true);
      expect(/^[\x20-\x7e]+\n$/.test(line)).toBe(true);
      expect(new TextDecoder().decode(new TextEncoder().encode(line))).toBe(line);
      expect(Object.keys(JSON.parse(line) as object)).toEqual(Object.keys(VALID[event]));
    }
  });
  it("rejects page events with sensitive keys, unknown fields or error objects", () => {
    const email = SENT("PAGE_EMAIL");
    rejects({ ...VALID["page.render.completed"], email }, email, "SENSITIVE_KEY");
    const status = SENT("PAGE_STATUS");
    rejects(
      { ...VALID["page.render.failed"], status_code: status },
      status,
      "FIELD_NOT_ALLOWED_FOR_EVENT"
    );
    const unknown = SENT("PAGE_UNKNOWN");
    rejects({ ...VALID["page.render.completed"], slug: unknown }, unknown, "UNKNOWN_KEY");
    const msg = SENT("PAGE_ERROR_MESSAGE");
    const stack = SENT("PAGE_ERROR_STACK");
    const err = new Error(msg);
    err.stack = stack;
    const rec = rejects(err, msg);
    for (const leak of leakForms(stack)) expect(rec.lines[0]).not.toContain(leak);
    const fieldError = new Error(SENT("PAGE_FIELD_ERROR"));
    rejects(
      { ...VALID["page.render.failed"], route: fieldError },
      SENT("PAGE_FIELD_ERROR"),
      "INVALID_FIELD_TYPE"
    );
    rejects(
      { ...VALID["page.render.completed"], error_code: "PAGE_RENDER_FAILED" },
      "PAGE_RENDER_FAILED",
      "FIELD_NOT_ALLOWED_FOR_EVENT"
    );
    const missingCode = { ...VALID["page.render.failed"] };
    delete missingCode.error_code;
    const missing = SENT("PAGE_MISSING_CODE");
    rejects({ ...missingCode, route: missing }, missing, "MISSING_REQUIRED_FIELD");
  });
});
describe("default stdout sink", () => {
  it("maps stdout write results and never retries", () => {
    const valid = VALID["http.request.completed"];
    const cases = [
      [true, { ok: true, status: "written" }],
      [false, { ok: true, status: "backpressured" }],
      [undefined, { ok: false, status: "write_failed" }]
    ] as const;
    for (const [ret, expected] of cases) {
      const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => ret as boolean);
      expect(emitterModule.emitLogEvent(valid)).toEqual(expected);
      expect(spy.mock.calls).toEqual([[expect.any(String), "utf8"]]);
      spy.mockRestore();
    }
    const throwSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => {
      throw new Error("stdout boom");
    });
    expect(emitterModule.emitLogEvent(valid)).toEqual({ ok: false, status: "write_failed" });
    expect(throwSpy.mock.calls).toEqual([[expect.any(String), "utf8"]]);
    throwSpy.mockRestore();
  });
});

describe("injected sink results and failure isolation", () => {
  it("handles every injected sink result without throwing or retrying", () => {
    const cases = [
      ["written", { ok: true, status: "written" }, "written"],
      ["backpressured", { ok: true, status: "backpressured" }, "backpressured"],
      ["failed", { ok: false, status: "write_failed" }, "failed"],
      [new Error("throw"), { ok: false, status: "write_failed" }, "failed"],
      ["bogus", { ok: false, status: "write_failed" }, "failed"],
      [undefined, { ok: false, status: "write_failed" }, "failed"],
      [Promise.resolve("written"), { ok: false, status: "write_failed" }, "failed"]
    ] as const;
    for (const [ret, expected] of cases) {
      const { sink, lines } = returning(ret);
      const emit = emitterModule.createLogEmitter({ sink });
      expect(emit(VALID["http.request.completed"])).toEqual(expected);
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toBe(FIXED);
    }
    for (const [ret, , fallback] of cases) {
      const { sink, lines } = returning(ret);
      const emit = emitterModule.createLogEmitter({ sink });
      expect(emit({ bad: true })).toEqual({ ok: false, status: "rejected", fallback });
      expect(lines).toEqual([FIXED]);
    }
  });
});

const C = VALID["http.request.completed"];
const F = VALID["app.startup.failed"];
const CL = `{"timestamp":"${TS}","level":"error","event":"http.request.completed","request_id":"${ID}","route":"/products/[slug]","http_method":"GET","status_code":500,"duration_ms":12.5,"correlation_id":"${ID}","component":"health","error_code":"INTERNAL_ERROR"}\n`;
const SPEC = EVENT_REGISTRY["http.request.completed"];
const CFIELDS = [...SPEC.required, ...SPEC.optional];
const SF = "timestamp level event request_id route http_method".split(" ");
SF.push("error_code", "component", "correlation_id");
const CTRL = ["\0", "\t", "\n", "\r", "\u007f", "\u0085", "\u009f", "\u2028", "\u2029"];
const WF = { ok: false, status: "write_failed" };
const RF = { ok: false, status: "rejected", fallback: "failed" };
const FRS = `{"timestamp":"${TS}","level":"error","event":"logging.schema_rejected","error_code":"LOG_SCHEMA_REJECTED"}`;
const FR = JSON.parse(FRS) as Record<string, unknown>;
function wrote(rec: RecordingSink, line: string): void {
  expect(rec.write).toHaveBeenCalledTimes(1);
  expect(rec.write).toHaveBeenCalledWith(line);
  expect(rec.lines).toEqual([line]);
}
function runSink(rec: RecordingSink, input: unknown, result: unknown, line: string): void {
  expect(emitterModule.createLogEmitter({ sink: rec.sink })(input)).toEqual(result);
  wrote(rec, line);
}
function stdoutRun(ret: unknown, input: unknown, result: unknown, line: string): void {
  const spy = vi.spyOn(process.stdout, "write").mockImplementation((() => {
    if (ret instanceof Error) throw ret;
    return ret;
  }) as never);
  let got: unknown;
  let calls: unknown[][] = [];
  try {
    got = emitterModule.emitLogEvent(input);
    calls = spy.mock.calls.map((call) => [...call]);
  } finally {
    spy.mockRestore();
  }
  expect(got).toEqual(result);
  expect(calls).toEqual([[line, "utf8"]]);
}
describe("C2 rejection matrix", () => {
  it("rejects all adversarial inputs with exact codes and fixed output", () => {
    for (const term of SENSITIVE_KEY_TERMS) {
      const s = SENT(`TERM_${term}`);
      expect(isSensitiveKey(term)).toBe(true);
      rejects({ ...COMPLETED, [term]: s }, s, "SENSITIVE_KEY");
    }
    const keyText =
      "Email eMail API_KEY api-key api_key Set-Cookie set_cookie x-auth-token xAuthToken x-api-key passwordHash Authorization e\uFF4Dail";
    for (const key of keyText.split(" ")) {
      const s = SENT(`KEY_${key.replace(/[^A-Za-z0-9]/g, "_")}`);
      expect(isSensitiveKey(key)).toBe(true);
      rejects({ ...COMPLETED, [key]: s }, s, "SENSITIVE_KEY");
    }
    const u = SENT("UNKNOWN_FIELD");
    const uk = `zz_${u}`;
    expect(isSensitiveKey(uk)).toBe(false);
    rejects({ ...COMPLETED, [uk]: u }, u, "UNKNOWN_KEY");
    const sym = SENT("SYMBOL_KEY");
    rejects({ ...COMPLETED, [Symbol("t407")]: sym }, sym, "UNKNOWN_KEY");
    const dis: Array<[string, string]> = [
      ["app.startup.failed", "route"],
      ["logging.schema_rejected", "correlation_id"]
    ];
    dis.push(["logging.schema_rejected", "component"]);
    for (const [event, field] of dis) {
      const s = SENT(`DISALLOWED_${field}`);
      const base = VALID[event as LogEventName];
      rejects({ ...base, [field]: s }, s, "FIELD_NOT_ALLOWED_FOR_EVENT");
    }
    for (const event of LOG_EVENTS) {
      const req = EVENT_REGISTRY[event].required;
      for (const removed of req) {
        const s = SENT(`MISSING_${event.replace(/\./g, "_")}_${removed}`);
        const donor = req.find((f) => f !== "event" && f !== removed) ?? req[0];
        const input: Record<string, unknown> = { ...VALID[event] };
        delete input[removed];
        if (donor !== undefined) input[donor] = s;
        rejects(input, s, "MISSING_REQUIRED_FIELD");
      }
    }
    expect(CFIELDS).toHaveLength(11);
    for (const field of CFIELDS) {
      const o = SENT(`NESTED_OBJ_${field}`);
      rejects({ ...C, [field]: { [o]: o } }, o);
      const a = SENT(`NESTED_ARR_${field}`);
      rejects({ ...C, [field]: [a] }, a);
    }
    const root = SENT("ERROR_ROOT");
    rejects(new Error(root), root);
    const fe = SENT("ERROR_FIELD");
    rejects({ ...C, error_code: new Error(fe) }, fe);
    rejects({ ...F, component: new Error(fe) }, fe);
    const msg = SENT("ERROR_MESSAGE");
    const stk = SENT("ERROR_STACK");
    const err = new Error(msg);
    err.stack = stk;
    const rec = rejects(err, msg);
    for (const leak of leakForms(stk)) expect(rec.lines[0]).not.toContain(leak);
    for (const key of ["message", "stack"]) {
      const s = SENT(`RECORD_${key.toUpperCase()}`);
      rejects({ ...VALID["http.request.unhandled"], [key]: s }, s, "SENSITIVE_KEY");
    }
    const events: Array<[string, string]> = [
      [`http.request.${SENT("UNREGISTERED")}`, SENT("UNREGISTERED")],
      ["totally.unknown.event", SENT("UNKNOWN_EVENT")],
      ["HTTP.REQUEST.COMPLETED", SENT("CASE_EVENT_UPPER")],
      ["Http.Request.Completed", SENT("CASE_EVENT_MIXED")]
    ];
    for (const [event, s] of events) rejects({ ...C, event, route: s }, s, "UNREGISTERED_EVENT");
    const lv = [
      ["warn", 200],
      ["error", 200],
      ["info", 404],
      ["info", 500],
      ["warn", 500]
    ] as const;
    const NE: Record<string, unknown> = { ...C };
    delete NE.error_code;
    for (const [level, status] of lv) {
      const s = SENT(`LEVEL_${status}_${level}`);
      const base = status === 500 ? C : { ...NE, status_code: status };
      rejects({ ...base, level }, s, "LEVEL_MISMATCH");
    }
    const errEvents = ["http.request.unhandled", "app.startup.failed", "logging.schema_rejected"];
    for (const event of errEvents) {
      for (const level of ["info", "warn", "debug"]) {
        const s = SENT(`LEVEL_${event.replace(/\./g, "_")}_${level}`);
        rejects({ ...VALID[event as LogEventName], level }, s, "LEVEL_MISMATCH");
      }
    }
    const lvl = SENT("ILLEGAL_LEVEL");
    rejects({ ...C, level: lvl }, lvl, "INVALID_LEVEL");
    const tsBad = [
      "2026-13-40T99:99:99.999Z",
      "2026-02-03T04:05:06Z",
      "2026-02-03T04:05:06.789+08:00"
    ];
    for (const timestamp of tsBad) rejects({ ...C, timestamp }, SENT("TS"), "INVALID_TIMESTAMP");
    const ts = SENT("STAMP_SENTINEL");
    rejects({ ...C, timestamp: ts }, ts, "INVALID_TIMESTAMP");
    const routes =
      "/health?probe= /products/abc/ https://evil.example/ /%2e%2e/ /health/ /health\u0007".split(
        " "
      );
    for (let i = 0; i < routes.length; i += 1) {
      const s = SENT(`ROUTE_${i}`);
      const route = i === 4 ? `/health/${s}/` : `${routes[i] as string}${s}`;
      rejects({ ...C, route }, s, i === 5 ? "CONTROL_CHARACTER" : "INVALID_ROUTE");
    }
    const badIds =
      "123e4567-e89b-12d3-a456-426614174000 123e4567-e89b-42d3-c456-426614174000 123E4567-E89B-42D3-A456-426614174000 123e4567-e89b-42d3-a456-42661417400".split(
        " "
      );
    badIds.push(`${ID}0`);
    const ub = SENT("UUID_BAD");
    for (const requestId of badIds) rejects({ ...C, request_id: requestId }, ub, "INVALID_ID");
    const uuid = SENT("UUID_SENTINEL");
    rejects({ ...C, request_id: uuid }, uuid, "INVALID_ID");
    const corr = SENT("UUID_CORRELATION");
    rejects({ ...C, correlation_id: corr }, corr, "INVALID_ID");
    const codes: Array<[string, string]> = [
      [SENT("CODE_FREE"), SENT("CODE_FREE")],
      [`SELECT * FROM users WHERE token='${SENT("CODE_SQL")}'`, SENT("CODE_SQL")],
      [`Error: ${SENT("CODE_ERROR")}`, SENT("CODE_ERROR")],
      ["", SENT("CODE_EMPTY")],
      ["TOTALLY_UNKNOWN_CODE", SENT("CODE_UNKNOWN")]
    ];
    for (const [error_code, s] of codes) rejects({ ...C, error_code }, s, "INVALID_ERROR_CODE");
    for (const field of SF) {
      for (let i = 0; i < CTRL.length; i += 1) {
        const s = SENT(`CTRL_${field}_${i}`);
        const value = `${String(C[field])}${CTRL[i]}${s}`;
        rejects({ ...C, [field]: value }, s, "CONTROL_CHARACTER");
      }
      const long = SENT(`LONG_${field}`);
      rejects({ ...C, [field]: `${long}${"a".repeat(129)}` }, long, "STRING_TOO_LONG");
    }
    const queries: Array<[string, string[]]> = [
      [`/health?probe=${SENT("QUERY_PROBE")}`, [SENT("QUERY_PROBE")]],
      [`/products/[slug]?probe=${SENT("QUERY_TEMPLATE")}`, [SENT("QUERY_TEMPLATE")]],
      [
        `/health?token=${SENT("QUERY_TOKEN")}&cookie=${SENT("QUERY_COOKIE")}`,
        [SENT("QUERY_TOKEN"), SENT("QUERY_COOKIE")]
      ]
    ];
    for (const [route, sentinels] of queries) {
      const input = { ...C, route };
      expect(validateLogEvent(input)).toEqual({ ok: false, code: "INVALID_ROUTE" });
      const r = rejects(input, sentinels[0] as string);
      for (const s of sentinels.slice(1)) expectFixedOnSink(r.lines, s);
    }
  });
});
describe("C2 getters, proxies and forged validator success", () => {
  it("never invokes enumerable getters and never triggers a proxy get trap", () => {
    for (const throwing of [false, true]) {
      for (const field of ["event", "route", "status_code", "timestamp", "duration_ms"]) {
        const s = SENT(`GETTER_${throwing ? "THROW" : "VALUE"}_${field}`);
        const getter = vi.fn((): unknown => {
          if (throwing) throw new Error(s);
          return s;
        });
        const input: Record<string, unknown> = { ...C };
        Object.defineProperty(input, field, { enumerable: true, configurable: true, get: getter });
        rejects(input, s, "INVALID_FIELD_TYPE");
        expect(getter).not.toHaveBeenCalled();
      }
    }
    const g = SENT("PROXY_GET");
    const get = vi.fn(() => g);
    const rec = recordingSink("written");
    runSink(rec, new Proxy({ ...C }, { get }), { ok: true, status: "written" }, CL);
    expect(get).not.toHaveBeenCalled();
    expect(CL).not.toContain(g);
  });
  it("absorbs throwing traps and revoked proxies into the fixed rejection", () => {
    for (const trap of ["ownKeys", "getOwnPropertyDescriptor", "getPrototypeOf"]) {
      const s = SENT(`PROXY_${trap}`);
      const thrower = () => {
        throw new Error(s);
      };
      const handler = { [trap]: thrower } as unknown as ProxyHandler<Record<string, unknown>>;
      rejects(new Proxy({ ...C }, handler), s);
    }
    const rev = Proxy.revocable({ ...C }, {});
    rev.revoke();
    rejects(rev.proxy, SENT("PROXY_REVOKED"));
  });
  it("rejects hostile values from a forged first validation", async () => {
    vi.resetModules();
    const actual =
      await vi.importActual<typeof import("../validate-log-event")>("../validate-log-event");
    const s1 = SENT("FORGED_SENSITIVE");
    const s2 = SENT("FORGED_EXTRA");
    const s3 = SENT("FORGED_CONTROL");
    const s4 = SENT("FORGED_SYMBOL");
    const s5 = SENT("FORGED_GETTER");
    const g = vi.fn(() => s5);
    const gv: Record<string, unknown> = { ...F };
    Object.defineProperty(gv, "component", { enumerable: true, configurable: true, get: g });
    const hostile: Array<[string, unknown]> = [
      [s1, { ...F, email: s1 }],
      [s2, { ...F, extra: s2 }],
      [s5, gv],
      [s3, { ...F, component: `we\u0000${s3}` }],
      [s4, { ...F, [Symbol("t407")]: s4 }]
    ];
    try {
      for (const [sentinel, value] of hostile) {
        let calls = 0;
        const controlled = vi.fn((input: unknown) => {
          calls += 1;
          return calls === 1 ? { ok: true, value } : actual.validateLogEvent(input);
        });
        vi.resetModules();
        vi.doMock("../validate-log-event", () => ({ validateLogEvent: controlled }));
        const fresh = await import("../log-emitter");
        const rec = recordingSink("written");
        const emit = fresh.createLogEmitter({ sink: rec.sink });
        expect(emit(value)).toEqual({ ok: false, status: "rejected", fallback: "written" });
        wrote(rec, FIXED);
        expectFixedOnSink(rec.lines, sentinel);
        expect(calls).toBe(4);
        expect(controlled.mock.calls[0]?.[0]).toBe(value);
        expect(controlled.mock.calls[1]?.[0]).toEqual(FR);
        expect(controlled.mock.calls[2]?.[0]).toEqual(FR);
        expect(controlled.mock.calls[3]?.[0]).toEqual(FR);
        expect(g).not.toHaveBeenCalled();
      }
    } finally {
      vi.doUnmock("../validate-log-event");
      vi.resetModules();
      await import("../log-emitter");
    }
  });
});
describe("C2 tampering, fallback recursion and sink results", () => {
  it("falls back to real stringify after a one-shot tamper and rejects", () => {
    const json = CL.slice(0, -1);
    const s = SENT("STRINGIFY");
    const tampers: string[] = [`${json}\n`, json.replace('"GET"', '"GE\\T"')];
    tampers.push(` ${json} `, json.replace('":"', '": "'));
    for (const tampered of tampers) {
      const rec = recordingSink("written");
      const emit = emitterModule.createLogEmitter({ sink: rec.sink });
      const spy = vi.spyOn(JSON, "stringify").mockImplementationOnce(() => tampered);
      let result: emitterModule.LogEmitResult | undefined;
      try {
        result = emit(C);
      } finally {
        spy.mockRestore();
      }
      expect(result).toEqual({ ok: false, status: "rejected", fallback: "written" });
      wrote(rec, FIXED);
      expectFixedOnSink(rec.lines, s);
      expect(rec.lines[0]).not.toContain(tampered);
      expect(rec.lines[0]).not.toContain(json);
    }
  });
  it("returns not_attempted without recursion when the fixed rejection record is rejected", async () => {
    vi.resetModules();
    const actual =
      await vi.importActual<typeof import("../validate-log-event")>("../validate-log-event");
    const controlled = vi.fn((input: unknown) => {
      const r = input as Record<string, unknown> | null;
      if (r !== null && typeof r === "object" && r.event === "logging.schema_rejected")
        return { ok: false, code: "INVALID_INPUT" };
      return actual.validateLogEvent(input);
    });
    vi.doMock("../validate-log-event", () => ({ validateLogEvent: controlled }));
    try {
      const fresh = await import("../log-emitter");
      const rec = recordingSink("written");
      const result = fresh.createLogEmitter({ sink: rec.sink })({ bad: true });
      expect(result).toEqual({ ok: false, status: "rejected", fallback: "not_attempted" });
      expect(rec.write).not.toHaveBeenCalled();
      expect(rec.lines).toEqual([]);
      expect(controlled).toHaveBeenCalledTimes(2);
      expect(controlled.mock.calls[0]?.[0]).toEqual({ bad: true });
      expect(controlled.mock.calls[1]?.[0]).toEqual(FR);
    } finally {
      vi.doUnmock("../validate-log-event");
      vi.resetModules();
      await import("../log-emitter");
    }
  });
  it("returns not_attempted when the fallback clock or serialization fails", () => {
    const rec = recordingSink("written");
    const emit = emitterModule.createLogEmitter({ sink: rec.sink });
    const clock = vi.spyOn(Date.prototype, "toISOString").mockImplementation(() => {
      throw new Error(SENT("CLOCK"));
    });
    let result: emitterModule.LogEmitResult | undefined;
    try {
      result = emit({ bad: true });
    } finally {
      clock.mockRestore();
    }
    expect(result).toEqual({ ok: false, status: "rejected", fallback: "not_attempted" });
    expect(rec.write).not.toHaveBeenCalled();
    const variants: Array<() => unknown> = [
      () => {
        throw new Error(SENT("FS"));
      },
      () => 123,
      () => "a\\b",
      () => "  {}  "
    ];
    for (const make of variants) {
      const r = recordingSink("written");
      const e = emitterModule.createLogEmitter({ sink: r.sink });
      const spy = vi.spyOn(JSON, "stringify").mockImplementationOnce(() => make() as string);
      let res: emitterModule.LogEmitResult | undefined;
      try {
        res = e({ bad: true });
      } finally {
        spy.mockRestore();
      }
      expect(res).toEqual({ ok: false, status: "rejected", fallback: "not_attempted" });
      expect(r.write).not.toHaveBeenCalled();
    }
  });
  it("maps injected sink results exactly once for valid and rejected input", () => {
    const bad = { bad: true };
    const thenFn = vi.fn();
    const thenGetter = vi.fn(() => thenFn);
    const thenable = Object.defineProperty({}, "then", { get: thenGetter });
    const pending = new Promise<string>(() => undefined);
    const rejected = Promise.reject(new Error(SENT("REJECTED_PROMISE")));
    rejected.catch(() => undefined);
    for (const ret of ["written", "backpressured"] as const) {
      runSink(recordingSink(ret), C, { ok: true, status: ret }, CL);
      runSink(recordingSink(ret), bad, { ok: false, status: "rejected", fallback: ret }, FIXED);
    }
    const bv: unknown[] = [undefined, null, true, false, 0, 1, "", "bogus"];
    bv.push({}, [], Symbol("t407"), pending, Promise.resolve("written"), thenable, rejected);
    for (const v of bv) runSink(recordingSink(v), C, WF, CL);
    const fv: unknown[] = ["failed", new Error(SENT("SINK_ERROR")), undefined, null, true, false];
    fv.push(0, 1, "", "bogus", {}, []);
    fv.push(Symbol("t407"), pending, Promise.resolve("written"), thenable, rejected);
    for (const v of fv) runSink(recordingSink(v), C, WF, CL);
    for (const v of fv) runSink(recordingSink(v), bad, RF, FIXED);
    runSink(recordingSink(SENT("SINK_THROW_STRING"), true), C, WF, CL);
    runSink(recordingSink(SENT("SINK_THROW_STRING"), true), bad, RF, FIXED);
    expect(thenGetter).not.toHaveBeenCalled();
    expect(thenFn).not.toHaveBeenCalled();
  });
  it("maps stdout results and keeps backpressure synchronous without listeners or timers", () => {
    const bad = { bad: true };
    const bv: unknown[] = [undefined, null, 0, 1, "true", "false", {}, []];
    bv.push(Symbol("t407"));
    stdoutRun(true, C, { ok: true, status: "written" }, CL);
    stdoutRun(false, C, { ok: true, status: "backpressured" }, CL);
    for (const v of bv) stdoutRun(v, C, WF, CL);
    stdoutRun(true, bad, { ok: false, status: "rejected", fallback: "written" }, FIXED);
    stdoutRun(false, bad, { ok: false, status: "rejected", fallback: "backpressured" }, FIXED);
    for (const v of bv) stdoutRun(v, bad, RF, FIXED);
    stdoutRun(new Error(SENT("STDOUT_THROW")), C, WF, CL);
    stdoutRun(new Error(SENT("STDOUT_FB_THROW")), bad, RF, FIXED);
    const write = vi.spyOn(process.stdout, "write").mockImplementation((() => false) as never);
    const on = vi.spyOn(process.stdout, "on");
    const once = vi.spyOn(process.stdout, "once");
    const add = vi.spyOn(process.stdout, "addListener");
    const pre = vi.spyOn(process.stdout, "prependListener");
    const drain = process.stdout.listenerCount("drain");
    const timers = vi.getTimerCount();
    let results: emitterModule.LogEmitResult[] = [];
    let calls: unknown[][] = [];
    let counts: number[] = [];
    try {
      results = [emitterModule.emitLogEvent(C), emitterModule.emitLogEvent(C)];
      calls = write.mock.calls.map((call) => [...call]);
      counts = [on, once, add, pre].map((s) => s.mock.calls.length);
    } finally {
      for (const s of [write, on, once, add, pre]) s.mockRestore();
    }
    expect(results).toEqual([
      { ok: true, status: "backpressured" },
      { ok: true, status: "backpressured" }
    ]);
    expect(calls).toEqual([
      [CL, "utf8"],
      [CL, "utf8"]
    ]);
    expect(counts).toEqual([0, 0, 0, 0]);
    expect(process.stdout.listenerCount("drain")).toBe(drain);
    expect(vi.getTimerCount()).toBe(timers);
  });
});
describe("C2 static and runtime isolation", () => {
  it("forbids console, stderr, network, dynamic loading and external globals in production sources", () => {
    const emitter = readFileSync(new URL("../log-emitter.ts", import.meta.url), "utf8");
    const sink = readFileSync(new URL("../stdout-log-sink.ts", import.meta.url), "utf8");
    const forbidden: RegExp[] = [/console/, /stderr/, /crypto/];
    forbidden.push(/import\s*\(/, /\brequire\s*\(/, /export\s+default/);
    forbidden.push(/\b(?:http|https|http2|net|tls|dgram|dns|undici)\b/);
    forbidden.push(
      /\b(?:globalThis|window|document|navigator|self|Deno|Bun|fetch|WebSocket|XMLHttpRequest|EventSource)\b/
    );
    for (const source of [emitter, sink])
      for (const re of forbidden) expect(source).not.toMatch(re);
    const imports = [...emitter.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    expect(imports).toEqual(["./log-schema", "./stdout-log-sink", "./validate-log-event"]);
    expect(sink).not.toMatch(/\bimport\b/);
    expect(emitter).not.toMatch(/\bprocess\b/);
    expect(sink).toContain('process.stdout.write(line, "utf8")');
    expect(sink.replace('process.stdout.write(line, "utf8")', "")).not.toMatch(/\bprocess\b/);
  });
  it("never calls network globals or core network modules during representative paths", async () => {
    const modules = ["node:http", "node:https", "node:http2", "node:net", "node:tls"];
    modules.push("node:dgram", "node:dns", "node:dns/promises", "undici");
    modules.push("http", "https", "http2", "net", "tls", "dgram", "dns", "dns/promises");
    const netCalls: Record<string, number> = {};
    const makeNet = (name: string): unknown => {
      const bump = () => {
        netCalls[name] = (netCalls[name] ?? 0) + 1;
      };
      return new Proxy(vi.fn(), {
        get: (t, prop) => (prop in t ? Reflect.get(t, prop) : makeNet(name)),
        apply: () => {
          bump();
          return makeNet(name);
        },
        construct: () => {
          bump();
          return makeNet(name) as object;
        }
      });
    };
    const namespace = (name: string): object =>
      new Proxy({}, { get: (_t, prop) => (prop === "__esModule" ? false : makeNet(name)) });
    const blocked = vi.fn(() => {
      throw new Error("network blocked");
    });
    vi.stubGlobal("fetch", blocked);
    vi.stubGlobal("WebSocket", blocked);
    vi.stubGlobal("XMLHttpRequest", blocked);
    for (const name of modules) vi.doMock(name, () => namespace(name));
    vi.resetModules();
    try {
      const fresh = await import("../log-emitter");
      const rec = recordingSink("written");
      const emit = fresh.createLogEmitter({ sink: rec.sink });
      expect(emit(C)).toEqual({ ok: true, status: "written" });
      for (const event of ["page.render.completed", "page.render.failed"] as const) {
        expect(emit(VALID[event])).toEqual({ ok: true, status: "written" });
      }
      expect(emit({ bad: true })).toEqual({ ok: false, status: "rejected", fallback: "written" });
      const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => {
        throw new Error("stdout blocked");
      });
      try {
        expect(fresh.emitLogEvent(C)).toEqual(WF);
        expect(fresh.emitLogEvent({ bad: true })).toEqual(RF);
      } finally {
        spy.mockRestore();
      }
      expect(blocked).not.toHaveBeenCalled();
      expect(netCalls).toEqual({});
    } finally {
      for (const name of modules) vi.doUnmock(name);
      vi.unstubAllGlobals();
      vi.resetModules();
      await import("../log-emitter");
    }
  });
  it("keeps /health isolated from emitter stdout failures and diagnostics", async () => {
    const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => {
      throw new Error(SENT("HEALTH"));
    });
    try {
      expect(emitterModule.emitLogEvent(C)).toEqual(WF);
      expect(emitterModule.emitLogEvent({ bad: true })).toEqual(RF);
      expect(spy.mock.calls).toHaveLength(2);
      const { GET: healthGet } = await import("../../../app/health/route");
      const response = await healthGet();
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('{"status":"ok"}');
      expect(response.headers.get("content-type")).toBe("application/json");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(spy.mock.calls).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });
  it("hits INVALID_STATUS_CODE and INVALID_DURATION_MS before later fields", () => {
    const base = {
      timestamp: TS,
      level: "error",
      event: "http.request.completed",
      request_id: ID,
      route: "/health",
      http_method: "GET",
      status_code: 999,
      duration_ms: 1
    };
    const s1 = SENT("STATUS");
    const i1 = { ...base, error_code: s1 };
    expect(validateLogEvent(i1)).toEqual({ ok: false, code: "INVALID_STATUS_CODE" });
    expectRejectedFixed(i1, s1);
    const s2 = SENT("DURATION_INF");
    const i2 = {
      ...base,
      level: "info",
      status_code: 200,
      duration_ms: Infinity,
      correlation_id: s2
    };
    expect(validateLogEvent(i2)).toEqual({ ok: false, code: "INVALID_DURATION_MS" });
    expectRejectedFixed(i2, s2);
    const s3 = SENT("DURATION_NEG");
    const i3 = { ...base, level: "info", status_code: 200, duration_ms: -1, correlation_id: s3 };
    expect(validateLogEvent(i3)).toEqual({ ok: false, code: "INVALID_DURATION_MS" });
    expectRejectedFixed(i3, s3);
  });
});
