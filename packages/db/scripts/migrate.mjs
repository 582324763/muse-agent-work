#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { acquirePsqlAdvisoryLock, assertNonProductionDatabase, runPsqlSql } from "./db-env.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, "..", "migrations");
const MIGRATION_ADVISORY_LOCK_KEY = 7245301030001;

function sqlLiteral(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function readApplied(url) {
  const result = runPsqlSql(
    url,
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename text PRIMARY KEY,
       sha256 char(64) NOT NULL,
       applied_at timestamptz NOT NULL DEFAULT now()
     );
     SELECT filename, sha256 FROM schema_migrations ORDER BY filename;`
  );
  if (result.status !== 0) {
    throw new Error(`Failed to read schema_migrations: ${result.stderr}`);
  }
  const applied = new Map();
  for (const line of result.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [filename, digest] = line.split("|");
    applied.set(filename, digest);
  }
  return applied;
}

async function main() {
  const url = process.env.DATABASE_URL;
  const { host, envLabel } = assertNonProductionDatabase(url);
  const lock = await acquirePsqlAdvisoryLock(url, MIGRATION_ADVISORY_LOCK_KEY);
  try {
    const applied = readApplied(url);
    const files = readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .sort();

    const digests = new Map();
    for (const filename of files) {
      const digest = createHash("sha256")
        .update(readFileSync(join(migrationsDir, filename)))
        .digest("hex");
      digests.set(filename, digest);
      const recorded = applied.get(filename);
      if (recorded !== undefined && recorded !== digest) {
        throw new Error(
          `Migration checksum drift detected for ${filename}: applied=${recorded}, local=${digest}`
        );
      }
    }
    for (const filename of applied.keys()) {
      if (!digests.has(filename)) {
        throw new Error(`Applied migration ${filename} has no matching local SQL file.`);
      }
    }

    let count = 0;
    for (const filename of files) {
      if (applied.has(filename)) continue;
      const sql = readFileSync(join(migrationsDir, filename), "utf8");
      const digest = digests.get(filename);
      process.stdout.write(`Applying migration ${filename} (${host}, ${envLabel})...\n`);
      const combined = [
        "BEGIN;",
        sql,
        `INSERT INTO schema_migrations (filename, sha256) VALUES (${sqlLiteral(filename)}, ${sqlLiteral(digest)});`,
        "COMMIT;"
      ].join("\n");
      const result = runPsqlSql(url, combined);
      if (result.status !== 0) {
        throw new Error(
          `Migration ${filename} failed with exit code ${result.status}: ${result.stderr}`
        );
      }
      count += 1;
    }
    process.stdout.write(
      `Migrations complete: ${count} applied, ${applied.size} already present.\n`
    );
  } finally {
    await lock.release();
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
