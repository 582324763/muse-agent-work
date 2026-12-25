#!/usr/bin/env node
/**
 * T103 one-click runtime acceptance (requires PostgreSQL 16 + psql on local/test DB).
 * Executes db:migrate / db:seed / db:probe twice (idempotency) and then the
 * negative contract SQL suite. Fails loudly when PG16/psql is unavailable;
 * never reports a synthetic pass.
 */

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNonProductionDatabase, runPsqlFile, runPsqlSql } from "./db-env.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const dbRoot = join(here, "..");
const scripts = ["migrate.mjs", "seed.mjs", "probe-transaction.mjs"];
const negativeSql = join(dbRoot, "tests", "negative-contract.sql");

function runNodeScript(url, script) {
  const result = spawnSync(process.execPath, [join(here, script)], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url }
  });
  if (result.error) {
    throw new Error(`Could not start ${script}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${script} failed with exit code ${result.status}`);
  }
}

function assertPg16(url) {
  let version;
  try {
    version = runPsqlSql(url, "SHOW server_version;");
  } catch (error) {
    throw new Error(`PostgreSQL 16 with psql is required for runtime acceptance: ${error.message}`);
  }
  if (version.status !== 0) {
    throw new Error(
      `PostgreSQL 16 with psql is required (cannot connect): ${version.stderr.trim()}`
    );
  }
  const major = Number(version.stdout.trim().split(".")[0]);
  if (major !== 16) {
    throw new Error(
      `PostgreSQL 16 is required for runtime acceptance; found ${version.stdout.trim()}`
    );
  }
  process.stdout.write(`Runtime acceptance target: PostgreSQL ${version.stdout.trim()}\n`);
}

function main() {
  const url = process.env.DATABASE_URL;
  const { host, envLabel } = assertNonProductionDatabase(url);
  process.stdout.write(`T103 runtime acceptance: ${host} (${envLabel})\n`);
  assertPg16(url);

  for (const pass of [1, 2]) {
    process.stdout.write(`=== Idempotency pass ${pass}/2 ===\n`);
    for (const script of scripts) {
      runNodeScript(url, script);
    }
  }

  process.stdout.write("=== Negative contract SQL suite ===\n");
  const status = runPsqlFile(url, negativeSql);
  if (status !== 0) {
    throw new Error(`Negative contract SQL suite failed with exit code ${status}`);
  }
  process.stdout.write("T103 runtime acceptance: ALL CHECKS PASSED (PG16, local/test only).\n");
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.stderr.write(
    "Runtime acceptance NOT completed. Required environment: PostgreSQL 16 + psql + a local/test DATABASE_URL passing the T103 non-production guard.\n"
  );
  process.exit(1);
}
