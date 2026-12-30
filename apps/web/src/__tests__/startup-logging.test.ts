import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerNode } from "../instrumentation-node";

const ENV_KEYS = ["NEXT_RUNTIME", "NEXT_PHASE", "DATABASE_URL", "NODE_ENV"] as const;
type EnvKey = (typeof ENV_KEYS)[number];
const env = process.env as Record<string, string | undefined>;
const FIXED_KEYS = ["timestamp", "level", "event", "error_code"];
const STARTUP_ERROR_MESSAGE =
  "[lumora] DB repository registration failed at Node startup; refusing to start.";
const SYNTHETIC = [
  "T407_E1_SENTINEL_9f3a7c2e1b4d5a6f",
  "t407.e1@example.invalid",
  "tok_t407_e1_synthetic_5c1d",
  "postgresql://t407_user:t407_pass@db.t407.invalid:5432/lumora?sslmode=require",
  "Server=db.t407.invalid;Database=lumora;User Id=t407_user;Password=t407_pass;"
];
const SYNTHETIC_ERROR = `synthetic startup failure ${SYNTHETIC.join(" | ")}`;
const NETWORK_IMPORT =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](?:node:)?(?:http|https|http2|net|tls|dns|dgram)["']/;
const CHAIN_FILES = [
  "../instrumentation-node.ts",
  "../lib/observability/log-emitter.ts",
  "../lib/observability/log-schema.ts",
  "../lib/observability/validate-log-event.ts",
  "../lib/observability/stdout-log-sink.ts"
];

let savedEnv: Record<EnvKey, string | undefined>;
let noise: ReturnType<typeof installNoiseSpies>;
let outbound: ReturnType<typeof installOutboundSpies>;

function installNoiseSpies() {
  const noop = () => undefined;
  return {
    stderr: vi.spyOn(process.stderr, "write").mockImplementation((() => true) as never),
    log: vi.spyOn(console, "log").mockImplementation(noop),
    info: vi.spyOn(console, "info").mockImplementation(noop),
    warn: vi.spyOn(console, "warn").mockImplementation(noop),
    error: vi.spyOn(console, "error").mockImplementation(noop),
    debug: vi.spyOn(console, "debug").mockImplementation(noop),
    trace: vi.spyOn(console, "trace").mockImplementation(noop)
  };
}

function installOutboundSpies() {
  const spies = { fetch: vi.fn(), WebSocket: vi.fn(), XMLHttpRequest: vi.fn() };
  vi.stubGlobal("fetch", spies.fetch);
  vi.stubGlobal("WebSocket", spies.WebSocket);
  vi.stubGlobal("XMLHttpRequest", spies.XMLHttpRequest);
  return spies;
}

function captureStdout(mode: "written" | "backpressured" | "throw" = "written") {
  const chunks: Buffer[] = [];
  const write = vi.spyOn(process.stdout, "write").mockImplementation(((
    chunk: string | Uint8Array
  ) => {
    if (mode === "throw") throw new Error("synthetic stdout failure");
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk));
    return mode === "written";
  }) as never);
  const bytes = (): Buffer => Buffer.concat(chunks);
  return { bytes, text: () => bytes().toString("utf8"), write };
}

function expectNoDiagnostics(): void {
  expect(noise.stderr.mock.calls).toEqual([]);
  expect(noise.log.mock.calls).toEqual([]);
  expect(noise.info.mock.calls).toEqual([]);
  expect(noise.warn.mock.calls).toEqual([]);
  expect(noise.error.mock.calls).toEqual([]);
  expect(noise.debug.mock.calls).toEqual([]);
  expect(noise.trace.mock.calls).toEqual([]);
}

function expectNoOutbound(): void {
  expect(outbound.fetch.mock.calls).toEqual([]);
  expect(outbound.WebSocket.mock.calls).toEqual([]);
  expect(outbound.XMLHttpRequest.mock.calls).toEqual([]);
}

function expectFixedStartupBytes(text: string): void {
  expect(text.endsWith("\n")).toBe(true);
  expect(text.split("\n")).toHaveLength(2);
  const line = text.slice(0, -1);
  const parsed = JSON.parse(line) as Record<string, unknown>;
  expect(Object.keys(parsed)).toEqual(FIXED_KEYS);
  expect(parsed.level).toBe("error");
  expect(parsed.event).toBe("app.startup.failed");
  expect(parsed.error_code).toBe("APP_STARTUP_FAILED");
  expect(parsed.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  expect(new Date(parsed.timestamp as string).toISOString()).toBe(parsed.timestamp);
  expect(line).toBe(
    `{"timestamp":"${parsed.timestamp as string}","level":"error","event":"app.startup.failed","error_code":"APP_STARTUP_FAILED"}`
  );
}

function expectNoSyntheticLeak(text: string): void {
  for (const value of SYNTHETIC) expect(text).not.toContain(value);
  for (const marker of ["Error:", "    at ", "stack", "cause"]) expect(text).not.toContain(marker);
}

async function importStartupWithMockDb(mockFactory: () => Record<string, unknown>): Promise<void> {
  vi.resetModules();
  vi.doMock("@lumora/db", mockFactory);
  try {
    const module = await import("../instrumentation-node");
    const caught = await module.registerNode().catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(Error);
    const failure = caught as Error & { cause?: unknown };
    expect(failure.message).toBe(STARTUP_ERROR_MESSAGE);
    expect(failure.cause).toBeUndefined();
  } finally {
    vi.doUnmock("@lumora/db");
    vi.resetModules();
  }
}

function registerFailureMock(target: "catalog" | "cart"): () => Record<string, unknown> {
  return () => ({
    registerDbCatalogRepository: () => {
      if (target === "catalog") throw new Error(SYNTHETIC_ERROR);
    },
    registerDbCartRepository: () => {
      if (target === "cart") throw new Error(SYNTHETIC_ERROR);
    }
  });
}

beforeEach(() => {
  savedEnv = {
    NEXT_RUNTIME: env.NEXT_RUNTIME,
    NEXT_PHASE: env.NEXT_PHASE,
    DATABASE_URL: env.DATABASE_URL,
    NODE_ENV: env.NODE_ENV
  };
  noise = installNoiseSpies();
  outbound = installOutboundSpies();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete env[key];
    else env[key] = savedEnv[key];
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock("@lumora/db");
  vi.resetModules();
});

describe("Node startup failure logging (T407-P1-E-1)", () => {
  it("emits one canonical UTC event before the production missing-DATABASE_URL rejection", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    delete env.DATABASE_URL;
    env.NODE_ENV = "production";
    const out = captureStdout();

    await expect(registerNode()).rejects.toThrow("DATABASE_URL is required at production startup");
    expectFixedStartupBytes(out.text());
    expect(out.write).toHaveBeenCalledTimes(1);
    expectNoDiagnostics();
    expectNoOutbound();
  });

  it("logs only the fixed event for a sentinel-bearing DB import failure", async () => {
    env.DATABASE_URL = SYNTHETIC[3];
    delete env.NEXT_PHASE;
    env.NODE_ENV = "production";
    const out = captureStdout();

    await importStartupWithMockDb(() => {
      throw new Error(SYNTHETIC_ERROR);
    });
    expectFixedStartupBytes(out.text());
    expectNoSyntheticLeak(out.text());
    expect(out.write).toHaveBeenCalledTimes(1);
    expectNoDiagnostics();
    expectNoOutbound();
  });

  it.each(["catalog", "cart"] as const)(
    "logs once and throws a fixed error when the %s repository registration throws",
    async (target) => {
      env.DATABASE_URL = SYNTHETIC[3];
      delete env.NEXT_PHASE;
      env.NODE_ENV = "production";
      const out = captureStdout();

      await importStartupWithMockDb(registerFailureMock(target));
      expectFixedStartupBytes(out.text());
      expectNoSyntheticLeak(out.text());
      expect(out.write).toHaveBeenCalledTimes(1);
      expectNoDiagnostics();
      expectNoOutbound();
    }
  );

  it("keeps startup failure unchanged when stdout backpressures or throws", async () => {
    env.NODE_ENV = "production";
    delete env.NEXT_PHASE;
    for (const mode of ["backpressured", "throw"] as const) {
      delete env.DATABASE_URL;
      const missingOut = captureStdout(mode);
      await expect(registerNode()).rejects.toThrow(
        "DATABASE_URL is required at production startup"
      );
      expect(missingOut.write).toHaveBeenCalledTimes(1);
      if (mode === "backpressured") expectFixedStartupBytes(missingOut.text());
      else expect(missingOut.bytes().length).toBe(0);
      missingOut.write.mockRestore();

      env.DATABASE_URL = SYNTHETIC[3];
      const registerOut = captureStdout(mode);
      await importStartupWithMockDb(registerFailureMock("cart"));
      expect(registerOut.write).toHaveBeenCalledTimes(1);
      if (mode === "backpressured") {
        expectFixedStartupBytes(registerOut.text());
        expectNoSyntheticLeak(registerOut.text());
      } else {
        expect(registerOut.bytes().length).toBe(0);
      }
      registerOut.write.mockRestore();
    }
    expectNoDiagnostics();
  });

  it("does not report non-critical or non-Node startup paths", async () => {
    const out = captureStdout();
    delete env.DATABASE_URL;
    delete env.NEXT_PHASE;
    env.NODE_ENV = "development";

    await registerNode();
    expect(out.text()).toBe("");
    expect(noise.warn).toHaveBeenCalledTimes(1);
    expect(noise.warn.mock.calls[0]?.[0]).toContain("DATABASE_URL is not set");
    expect(noise.error.mock.calls).toEqual([]);
    noise.warn.mockClear();

    env.NODE_ENV = "production";
    env.NEXT_PHASE = "phase-production-build";
    await expect(registerNode()).resolves.toBeUndefined();
    expect(out.text()).toBe("");

    delete env.NEXT_PHASE;
    env.NEXT_RUNTIME = "edge";
    const { register } = await import("../instrumentation");
    await expect(register()).resolves.toBeUndefined();
    expect(out.text()).toBe("");
    expect(noise.warn.mock.calls).toEqual([]);
    expect(noise.error.mock.calls).toEqual([]);
    expect(out.write.mock.calls).toEqual([]);
  });

  it("adds no network client, monitoring SDK, external URL, DSN or secret to the startup chain", () => {
    for (const relative of CHAIN_FILES) {
      const source = readFileSync(new URL(relative, import.meta.url), "utf8");
      expect(source).not.toMatch(NETWORK_IMPORT);
      expect(source).not.toMatch(/\b(?:fetch|WebSocket|XMLHttpRequest)\s*\(/);
      expect(source).not.toMatch(/https?:\/\//);
      expect(source).not.toMatch(/sentry|datadog|newrelic|opentelemetry/i);
      expect(source).not.toMatch(/(?:postgres(?:ql)?|mysql|mongodb|redis):\/\//i);
    }
    const startupSource = readFileSync(
      new URL("../instrumentation-node.ts", import.meta.url),
      "utf8"
    );
    expect(startupSource).not.toMatch(
      /\b(?:dsn|token|secret|password|passwd|api[_-]?key|credential)\b/i
    );
  });
});
