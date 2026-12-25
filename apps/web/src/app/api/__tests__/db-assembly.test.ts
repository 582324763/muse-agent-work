import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbCatalogRepository, registerDbCatalogRepository } from "@lumora/db";
import {
  getCatalogRepository,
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

describe("P1-1 production catalog assembly", () => {
  it("replaces the in-memory catalog with DbCatalogRepository once on Node startup", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    env.DATABASE_URL = "postgresql://localhost/lumora_test";
    env.NODE_ENV = "production";

    const memoryRepository = getCatalogRepository();
    expect(memoryRepository).toBeInstanceOf(InMemoryCatalogRepository);

    await register();
    const registered = getCatalogRepository();
    expect(registered).toBeInstanceOf(DbCatalogRepository);
    expect(registered).not.toBe(memoryRepository);

    await register();
    expect(getCatalogRepository()).toBe(registered);
    registerDbCatalogRepository();
    expect(getCatalogRepository()).toBe(registered);
  });

  it("fails fast in production when DATABASE_URL is missing", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    delete env.DATABASE_URL;
    env.NODE_ENV = "production";
    const memoryRepository = getCatalogRepository();

    await expect(register()).rejects.toThrow("DATABASE_URL is required at production startup");
    expect(getCatalogRepository()).toBe(memoryRepository);
    expect(getCatalogRepository()).toBeInstanceOf(InMemoryCatalogRepository);
  });

  it("keeps the in-memory catalog with an explicit warning outside production", async () => {
    env.NEXT_RUNTIME = "nodejs";
    delete env.NEXT_PHASE;
    delete env.DATABASE_URL;
    env.NODE_ENV = "development";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const memoryRepository = getCatalogRepository();

    await register();
    expect(getCatalogRepository()).toBe(memoryRepository);
    expect(getCatalogRepository()).toBeInstanceOf(InMemoryCatalogRepository);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("DATABASE_URL is not set"));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("DbCatalogRepository is not registered")
    );
  });

  it("skips DB registration for edge and production-build runtimes", async () => {
    delete env.DATABASE_URL;
    env.NODE_ENV = "production";
    const memoryRepository = getCatalogRepository();

    env.NEXT_RUNTIME = "edge";
    delete env.NEXT_PHASE;
    await expect(register()).resolves.toBeUndefined();
    expect(getCatalogRepository()).toBe(memoryRepository);

    env.NEXT_RUNTIME = "nodejs";
    env.NEXT_PHASE = "phase-production-build";
    await expect(register()).resolves.toBeUndefined();
    expect(getCatalogRepository()).toBe(memoryRepository);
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
