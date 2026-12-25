import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dbRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(dbRoot, "..", "..");
const manifest = JSON.parse(readFileSync(join(dbRoot, "package.json"), "utf8"));
const rootPackage = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
const corePackage = JSON.parse(
  readFileSync(join(repoRoot, "packages", "core", "package.json"), "utf8")
);

/** Exact pinned semver only (no ranges, tags, workspace protocol or aliases). */
const EXACT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * P2-3 waiver: the "@lumora/core@0.1.0-contract-v1" header of
 * migrations/0001_initial_schema.sql is historical text only. The authoritative
 * contract version is the one declared in src/schema.ts (0.2.0-contract-v2) and
 * pinned by the manifest assertions below. 0001 is intentionally kept
 * byte-identical because schema_migrations records its sha256; editing the
 * header would trigger checksum drift.
 */
test("package manifest follows workspace naming and is private ESM", () => {
  assert.equal(manifest.name, "@lumora/db");
  assert.equal(manifest.private, true);
  assert.equal(manifest.type, "module");
  assert.equal(manifest.version, "0.1.0");
  assert.equal(corePackage.version, "0.2.0-contract-v2");
  assert.equal(rootPackage.packageManager, "pnpm@9.15.4");
  assert.equal(rootPackage.engines.node, "22.14.0");
});

test("all manifest dependency versions are exact pins without ^ or ~", () => {
  assert.deepEqual(manifest.dependencies, {
    "@lumora/core": "workspace:*",
    "drizzle-orm": "0.38.3",
    pg: "8.13.1"
  });
  assert.equal(manifest.devDependencies["drizzle-kit"], "0.30.4");
  assert.equal(manifest.devDependencies["@types/pg"], "8.11.11");
  assert.equal(manifest.devDependencies["@types/node"], "22.13.4");
  assert.equal(manifest.devDependencies.typescript, rootPackage.devDependencies.typescript);
  assert.equal(manifest.devDependencies.eslint, rootPackage.devDependencies.eslint);

  // "@lumora/core" is a workspace-internal package; it must stay on the
  // workspace protocol instead of an exact registry pin. All external
  // dependencies (drizzle-orm, pg, dev tooling) remain exact-pinned.
  const workspaceDependencies = new Set(["@lumora/core"]);

  for (const section of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies"
  ]) {
    for (const [name, version] of Object.entries(manifest[section] ?? {})) {
      if (section === "dependencies" && workspaceDependencies.has(name)) {
        assert.equal(version, "workspace:*", `${section}.${name} must stay a workspace:* link`);
        continue;
      }
      assert.match(version, EXACT_SEMVER, `${section}.${name} must be an exact pinned version`);
      assert.doesNotMatch(version, /[~^]|latest|workspace:|npm:/);
    }
  }
  assert.equal(manifest.pnpm, undefined, "no package-level overrides or patched versions");
});

test("db:* scripts align across @lumora/db and root package.json", () => {
  const expected = {
    "db:migrate": "node scripts/migrate.mjs",
    "db:seed": "node scripts/seed.mjs",
    "db:probe": "node scripts/probe-transaction.mjs",
    "db:check":
      "node --test tests/migration-contract.test.mjs tests/drizzle-schema.test.mjs tests/manifest-contract.test.mjs",
    "db:verify": "node scripts/verify-runtime.mjs"
  };
  for (const [script, command] of Object.entries(expected)) {
    assert.equal(manifest.scripts[script], command, `@lumora/db script ${script}`);
    const expectedRootCommand = command.startsWith("node --test ")
      ? command.replaceAll("tests/", "packages/db/tests/")
      : command.replace(/^node /, "node packages/db/");
    assert.equal(rootPackage.scripts[script], expectedRootCommand, `root script ${script}`);
  }
  // `test` runs the db:check node:test contract suite first and then the
  // vitest repository suite under src; db:check itself stays node:test-only.
  assert.equal(manifest.scripts.test, `${manifest.scripts["db:check"]} && vitest run src`);
  assert.equal(manifest.scripts.typecheck, "tsc --noEmit");
  assert.equal(manifest.scripts.lint, "eslint .");
});

test("no range or unpinned dependency leaks into root devDependencies", () => {
  for (const [name, version] of Object.entries(rootPackage.devDependencies)) {
    assert.match(version, EXACT_SEMVER, `root devDependencies.${name} must stay exact`);
  }
  assert.equal(rootPackage.devDependencies["drizzle-orm"], undefined);
  assert.equal(rootPackage.devDependencies.pg, undefined);
  assert.equal(rootPackage.devDependencies["drizzle-kit"], undefined);
  assert.equal(rootPackage.devDependencies["@types/pg"], undefined);
});
