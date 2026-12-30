import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EVENT_REGISTRY, LOG_EVENTS, type LogEventName } from "../log-schema";
import * as sinkModule from "../stdout-log-sink";
import * as emitterModule from "../log-emitter";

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

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(TS) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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
