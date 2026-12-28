#!/usr/bin/env node
/**
 * T406-A test-only launcher (PR-A scope; started by playwright.config.ts webServer).
 *
 * Why a launcher instead of `next dev`:
 *  - the in-memory catalog repository ships empty and no seed runs outside production,
 *    so the storefront would render an empty catalog;
 *  - the composition root (packages/core/src/server/domain/registry.ts) keeps the
 *    repositories on `globalThis.__lumoraDomainRegistryV1`, and only a process that
 *    owns that global before the first request can seed it.
 *
 * The launcher therefore (1) fails closed on the environment, (2) registers
 * InMemoryCatalogRepository / InMemoryCartRepository with deterministic fixture data,
 * and (3) starts `next dev` programmatically **in this same process**, so SSR pages
 * and /api/cart* route handlers share one registry and one in-memory cart state.
 *
 * No application code, API route or middleware is modified, and no request is
 * intercepted or mocked: pages and API handlers run the real services.
 */
import { createServer } from "node:http";
import { createRequire, register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { seedCategories, seedProducts } from "./seed-data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const webDir = path.join(repoRoot, "apps", "web");
const coreServerEntry = path.join(repoRoot, "packages", "core", "src", "server", "index.ts");

const port = Number.parseInt(process.env.E2E_PORT ?? "3111", 10);
const hostname = "127.0.0.1";
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error(`[e2e] E2E_PORT must be a valid port, received "${process.env.E2E_PORT}".`);
}

/**
 * Fail closed on the environment: the soft-launch E2E runs on the in-memory
 * repositories only, so DATABASE_URL must never reach Next or instrumentation.
 */
if ((process.env.DATABASE_URL ?? "").trim() !== "") {
  console.warn(
    "[e2e] DATABASE_URL is present in the environment; dropping it so this run cannot reach a database."
  );
  delete process.env.DATABASE_URL;
}
process.env.NODE_ENV = "development";
process.env.NEXT_TELEMETRY_DISABLED = "1";

register("./ts-resolve-hooks.mjs", import.meta.url);
const core = await import(pathToFileURL(coreServerEntry).href);
const {
  InMemoryCartRepository,
  InMemoryCatalogRepository,
  setCartRepository,
  setCatalogRepository
} = core;

setCatalogRepository(new InMemoryCatalogRepository(seedProducts, seedCategories));
setCartRepository(new InMemoryCartRepository());
console.log(
  `[e2e] seeded in-memory catalog: ${seedCategories.length} categories, ${seedProducts.length} products.`
);

const requireFromWeb = createRequire(path.join(webDir, "package.json"));
const nextModule = requireFromWeb("next");
const next = nextModule.default ?? nextModule;

const app = next({ dev: true, dir: webDir, hostname, port });
await app.prepare();

if ((process.env.DATABASE_URL ?? "").trim() !== "") {
  throw new Error(
    "[e2e] DATABASE_URL became available while Next loaded its environment; refusing to start."
  );
}

const handleRequest = app.getRequestHandler();
const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error("[e2e] request handler failed", error);
    response.statusCode = 500;
    response.end("Internal Server Error");
  });
});

server.listen(port, hostname, () => {
  console.log(`[e2e] ready on http://${hostname}:${port}/en`);
});
