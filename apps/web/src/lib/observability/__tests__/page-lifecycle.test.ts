import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogEmitter, type EmitLogEvent } from "../log-emitter";
import type { LogSink } from "../stdout-log-sink";
import type { PageRouteTemplate } from "../log-schema";
import { observePageRender } from "../page-lifecycle";

const ROUTE = "/[locale]/products/[slug]" as const satisfies PageRouteTemplate;
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const COMPLETED_KEYS = "timestamp,level,event,route,duration_ms";
const FAILED_KEYS = `${COMPLETED_KEYS},error_code`;
const SENT = "T407_SENTINEL_F2_9f3a7c2e1b4d5a6f";
type Rec = Record<string, unknown>;

const capture = () => {
  const lines: string[] = [];
  const sink: LogSink = { write: (line) => (lines.push(line), "written") };
  return { lines, emit: createLogEmitter({ sink }) };
};
const parse = (line: string): Rec => {
  expect(line.endsWith("\n")).toBe(true);
  expect(line.slice(0, -1)).not.toMatch(/[\r\n]/);
  return JSON.parse(line) as Rec;
};
const keys = (rec: Rec): string => Object.keys(rec).join(",");
const fields = (rec: Rec, names: string[]): string =>
  JSON.stringify(names.map((name) => rec[name] ?? null));
const clock = (...values: number[]): (() => number) => {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)]!;
};
const caught = (run: () => unknown): unknown => {
  try {
    run();
    return undefined;
  } catch (error) {
    return error;
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("observePageRender terminal events", () => {
  it("sync success: returns the same value and logs one completed event", () => {
    const { lines, emit } = capture();
    const value = { ok: true, sentinel: SENT };
    const out = observePageRender(ROUTE, () => value, { emit, now: clock(10, 22.3456) });
    expect(out).toBe(value);
    expect(lines).toHaveLength(1);
    const rec = parse(lines[0]!);
    expect(keys(rec)).toBe(COMPLETED_KEYS);
    expect(fields(rec, ["level", "event", "route", "duration_ms"])).toBe(
      '["info","page.render.completed","/[locale]/products/[slug]",12.346]'
    );
    expect(rec.timestamp).toMatch(TS);
    expect("error_code" in rec).toBe(false);
    expect(lines[0]).not.toContain(SENT);
  });

  it("async success: returns the same promise and logs one completed event after resolve", async () => {
    const { lines, emit } = capture();
    const value = { ok: true };
    const promise = Promise.resolve(value);
    const out = observePageRender(ROUTE, () => promise, { emit, now: clock(1, 4.5) });
    expect(out).toBe(promise);
    expect(lines).toHaveLength(0);
    expect(await out).toBe(value);
    expect(lines).toHaveLength(1);
    const rec = parse(lines[0]!);
    expect(keys(rec)).toBe(COMPLETED_KEYS);
    expect(fields(rec, ["level", "event", "route", "duration_ms"])).toBe(
      '["info","page.render.completed","/[locale]/products/[slug]",3.5]'
    );
    expect(rec.timestamp).toMatch(TS);
    expect("error_code" in rec).toBe(false);
  });

  it("sync throw: rethrows the same error and logs one failed event", () => {
    const { lines, emit } = capture();
    const boom = new Error(`page boom ${SENT}`);
    const error = caught(() =>
      observePageRender(
        ROUTE,
        () => {
          throw boom;
        },
        { emit, now: clock(2, 5.25) }
      )
    );
    expect(error).toBe(boom);
    expect(lines).toHaveLength(1);
    const rec = parse(lines[0]!);
    expect(keys(rec)).toBe(FAILED_KEYS);
    expect(fields(rec, ["level", "event", "route", "duration_ms", "error_code"])).toBe(
      '["error","page.render.failed","/[locale]/products/[slug]",3.25,"PAGE_RENDER_FAILED"]'
    );
    expect(rec.timestamp).toMatch(TS);
    expect(lines[0]).not.toContain(SENT);
    expect(lines[0]).not.toContain("page boom");
  });

  it("async reject: keeps the same rejection and logs one failed event", async () => {
    const { lines, emit } = capture();
    const boom = new Error(`page boom ${SENT}`);
    const promise = Promise.reject(boom);
    const out = observePageRender(ROUTE, () => promise, { emit, now: clock(7, 9.5) });
    expect(out).toBe(promise);
    const error = await out.then(
      () => undefined,
      (reason: unknown) => reason
    );
    expect(error).toBe(boom);
    expect(lines).toHaveLength(1);
    const rec = parse(lines[0]!);
    expect(keys(rec)).toBe(FAILED_KEYS);
    expect(fields(rec, ["level", "event", "route", "duration_ms", "error_code"])).toBe(
      '["error","page.render.failed","/[locale]/products/[slug]",2.5,"PAGE_RENDER_FAILED"]'
    );
    expect(rec.timestamp).toMatch(TS);
    expect(lines[0]).not.toContain(SENT);
  });
});

describe("observePageRender fail-open", () => {
  it("keeps values and error identity when the emitter throws or rejects validation", async () => {
    const boom = new Error(`emitter ${SENT}`);
    const throwing: EmitLogEvent = () => {
      throw boom;
    };
    const rejecting: EmitLogEvent = () => ({
      ok: false,
      status: "rejected",
      fallback: "not_attempted"
    });
    const asyncRejecting = (() => Promise.reject(boom)) as unknown as EmitLogEvent;
    const value = { ok: true };
    for (const emit of [throwing, rejecting, asyncRejecting]) {
      const options = { emit, now: clock(0, 1) };
      expect(observePageRender(ROUTE, () => value, options)).toBe(value);
      const fail = new Error(`page ${SENT}`);
      const error = caught(() =>
        observePageRender(
          ROUTE,
          () => {
            throw fail;
          },
          options
        )
      );
      expect(error).toBe(fail);
      expect(await observePageRender(ROUTE, () => Promise.resolve(value), options)).toBe(value);
      const rejected = await observePageRender(ROUTE, () => Promise.reject(fail), options).then(
        () => undefined,
        (reason: unknown) => reason
      );
      expect(rejected).toBe(fail);
      await Promise.resolve();
    }
  });

  it("never echoes sentinels or handler payloads while logging only the template", () => {
    const { lines, emit } = capture();
    const slug = `actual-slug-${SENT}`;
    const params = { slug };
    const value = { params, slug };
    expect(
      observePageRender(
        ROUTE,
        () => {
          void params;
          return value;
        },
        { emit, now: clock(0, 2) }
      )
    ).toBe(value);
    const fail = new Error(`message ${SENT}`);
    const error = caught(() =>
      observePageRender(
        ROUTE,
        () => {
          throw fail;
        },
        { emit, now: clock(0, 2) }
      )
    );
    expect(error).toBe(fail);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).not.toContain(SENT);
      expect(line).not.toContain("actual-slug");
      expect(line).not.toContain("message");
    }
  });

  it("logs one fixed rejection for an invalid route cast and keeps handler semantics", () => {
    const { lines, emit } = capture();
    const bad =
      `/[locale]/products/actual-slug-${SENT}?probe=${SENT}` as unknown as PageRouteTemplate;
    const render = vi.fn(() => ({ ok: true }));
    const value = observePageRender(bad, render, { emit, now: clock(0, 1) });
    expect(value).toEqual({ ok: true });
    expect(render).toHaveBeenCalledTimes(1);
    expect(lines).toHaveLength(1);
    const rec = parse(lines[0]!);
    expect(keys(rec)).toBe("timestamp,level,event,error_code");
    expect(fields(rec, ["level", "event", "error_code"])).toBe(
      '["error","logging.schema_rejected","LOG_SCHEMA_REJECTED"]'
    );
    expect(lines[0]).not.toContain(SENT);
    expect(lines[0]).not.toContain("actual-slug");
    expect(lines[0]).not.toContain("probe");
    const boom = new Error(`page ${SENT}`);
    const error = caught(() =>
      observePageRender(
        bad,
        () => {
          throw boom;
        },
        { emit, now: clock(0, 1) }
      )
    );
    expect(error).toBe(boom);
    expect(lines).toHaveLength(2);
    expect(parse(lines[1]!).event).toBe("logging.schema_rejected");
    expect(lines[1]).not.toContain(SENT);
  });
});

describe("observePageRender duration", () => {
  it("stays non-negative, finite and 0.001 ms rounded across clock faults and rollback", () => {
    const cases: Array<[() => number, number]> = [
      [clock(10, 5), 0],
      [clock(5, 5), 0],
      [clock(Number.NaN, 10), 0],
      [clock(0, Number.NaN), 0],
      [clock(0, Number.POSITIVE_INFINITY), 0],
      [clock(0, Number.NEGATIVE_INFINITY), 0],
      [
        (): number => {
          throw new Error("clock");
        },
        0
      ],
      [clock(0, Number.MAX_VALUE), 0],
      [clock(100, 112.3456), 12.346],
      [clock(0, 0.0014), 0.001],
      [clock(0, 0.0015), 0.002]
    ];
    for (const [now, want] of cases) {
      const { lines, emit } = capture();
      const value = { ok: true };
      expect(observePageRender(ROUTE, () => value, { emit, now })).toBe(value);
      expect(lines).toHaveLength(1);
      const rec = parse(lines[0]!);
      expect(rec.event).toBe("page.render.completed");
      expect(rec.duration_ms).toBe(want);
      expect(Number.isFinite(rec.duration_ms)).toBe(true);
      expect(rec.duration_ms as number).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("observePageRender isolation", () => {
  it("performs no network calls and leaves stdout/stderr untouched with an injected emitter", async () => {
    const net = vi.fn((): never => {
      throw new Error("network forbidden");
    });
    vi.stubGlobal("fetch", net);
    vi.stubGlobal("WebSocket", net);
    vi.stubGlobal("XMLHttpRequest", net);
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { lines, emit } = capture();
    const value = await observePageRender(ROUTE, async () => ({ ok: true }), {
      emit,
      now: clock(0, 2)
    });
    expect(value).toEqual({ ok: true });
    expect(lines).toHaveLength(1);
    expect(net).not.toHaveBeenCalled();
    expect(out).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });

  it("imports only the frozen emitter, schema and node clock", () => {
    const src = readFileSync(new URL("../page-lifecycle.ts", import.meta.url), "utf8");
    const specs = [...src.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].map((m) => m[1]).sort();
    expect(specs).toEqual(["./log-emitter", "./log-schema", "node:perf_hooks"]);
    expect(src).not.toMatch(
      /console|stderr|process\.|import\s*\(|require\s*\(|\bfetch\b|WebSocket|XMLHttpRequest|Math\.random|setTimeout|setInterval|setImmediate|queueMicrotask|undici|node:http|node:https|node:net|node:dns/
    );
  });
});
