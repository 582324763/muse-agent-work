import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DbCartRepository,
  DbCatalogRepository,
  registerDbCartRepository,
  registerDbCatalogRepository
} from "@lumora/db";
import {
  getCartRepository,
  getCatalogRepository,
  InMemoryCartRepository,
  InMemoryCatalogRepository,
  resetDomainRepositories
} from "@lumora/core/server";
import { register } from "../../../instrumentation";

const ENV_KEYS = ["NEXT_RUNTIME", "NEXT_PHASE", "DATABASE_URL", "NODE_ENV"] as const;
type EnvKey = (typeof ENV_KEYS)[number];
const env = process.env as Record<string, string | undefined>;

let savedEnv: Record<EnvKey, string | undefined>;

beforeEach(() => {
  savedEnv = {
    NEXT_RUNTIME: env.NEXT_RUNTIME,
    NEXT_PHASE: env.NEXT_PHASE,
    DATABASE_URL: env.DATABASE_URL,
    NODE_ENV: env.NODE_ENV
  };
  resetDomainRepositories();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete env[key];
    else env[key] = savedEnv[key];
  }
  vi.restoreAllMocks();
  resetDomainRepositories();
});

describe("P1-1 production catalog and cart assembly", () => {
  it("replaces the in-memory catalog and cart with DB repositories once on Node startup", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    env.DATABASE_URL = "postgresql://localhost/lumora_test";
    env.NODE_ENV = "production";

    const memoryCatalog = getCatalogRepository();
    const memoryCart = getCartRepository();
    expect(memoryCatalog).toBeInstanceOf(InMemoryCatalogRepository);
    expect(memoryCart).toBeInstanceOf(InMemoryCartRepository);

    await register();
    const registeredCatalog = getCatalogRepository();
    const registeredCart = getCartRepository();
    expect(registeredCatalog).toBeInstanceOf(DbCatalogRepository);
    expect(registeredCart).toBeInstanceOf(DbCartRepository);
    expect(registeredCatalog).not.toBe(memoryCatalog);
    expect(registeredCart).not.toBe(memoryCart);

    await register();
    expect(getCatalogRepository()).toBe(registeredCatalog);
    expect(getCartRepository()).toBe(registeredCart);
    registerDbCatalogRepository();
    registerDbCartRepository();
    expect(getCatalogRepository()).toBe(registeredCatalog);
    expect(getCartRepository()).toBe(registeredCart);
  });

  it("fails fast in production when DATABASE_URL is missing", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    delete env.DATABASE_URL;
    env.NODE_ENV = "production";
    const memoryCatalog = getCatalogRepository();
    const memoryCart = getCartRepository();
    const stdoutChunks: Buffer[] = [];
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array
    ) => {
      stdoutChunks.push(
        typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk)
      );
      return true;
    }) as never);

    await expect(register()).rejects.toThrow("DATABASE_URL is required at production startup");
    expect(getCatalogRepository()).toBe(memoryCatalog);
    expect(getCartRepository()).toBe(memoryCart);
    expect(getCatalogRepository()).toBeInstanceOf(InMemoryCatalogRepository);
    expect(getCartRepository()).toBeInstanceOf(InMemoryCartRepository);
    const output = Buffer.concat(stdoutChunks).toString("utf8");
    const lines = output.split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
      level: "error",
      event: "app.startup.failed",
      error_code: "APP_STARTUP_FAILED"
    });
    expect(stdout).toHaveBeenCalledTimes(1);
  });

  it("keeps the in-memory catalog and cart with an explicit warning outside production", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    delete env.DATABASE_URL;
    env.NODE_ENV = "development";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const memoryCatalog = getCatalogRepository();
    const memoryCart = getCartRepository();

    await register();
    expect(getCatalogRepository()).toBe(memoryCatalog);
    expect(getCartRepository()).toBe(memoryCart);
    expect(getCatalogRepository()).toBeInstanceOf(InMemoryCatalogRepository);
    expect(getCartRepository()).toBeInstanceOf(InMemoryCartRepository);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("DATABASE_URL is not set"));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("DbCatalogRepository is not registered")
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("DbCartRepository is not registered")
    );
  });

  it("skips DB registration for edge and production-build runtimes", async () => {
    delete env.DATABASE_URL;
    env.NODE_ENV = "production";
    const memoryCatalog = getCatalogRepository();
    const memoryCart = getCartRepository();

    env.NEXT_RUNTIME = "edge";
    delete env.NEXT_PHASE;
    await expect(register()).resolves.toBeUndefined();
    expect(getCatalogRepository()).toBe(memoryCatalog);
    expect(getCartRepository()).toBe(memoryCart);

    env.NEXT_RUNTIME = "nodejs";
    env.NEXT_PHASE = "phase-production-build";
    await expect(register()).resolves.toBeUndefined();
    expect(getCatalogRepository()).toBe(memoryCatalog);
    expect(getCartRepository()).toBe(memoryCart);
  });

  it("keeps the edge runtime isolated from Node startup code and @lumora/db", async () => {
    env.NEXT_RUNTIME = "edge";
    delete env.NEXT_PHASE;
    delete env.DATABASE_URL;
    env.NODE_ENV = "production";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();
    vi.doMock("../../../instrumentation-node", () => {
      throw new Error("edge runtime must not load instrumentation-node");
    });
    vi.doMock("@lumora/db", () => {
      throw new Error("edge runtime must not load @lumora/db");
    });

    try {
      const { register: registerEdge } = await import("../../../instrumentation");
      await expect(registerEdge()).resolves.toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("../../../instrumentation-node");
      vi.doUnmock("@lumora/db");
      vi.resetModules();
    }
  });
});
