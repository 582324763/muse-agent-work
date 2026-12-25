#!/usr/bin/env node
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNonProductionDatabase, runPsqlFile, runPsqlSql } from "./db-env.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, "..", "seed");

function main() {
  const url = process.env.DATABASE_URL;
  const { host, envLabel } = assertNonProductionDatabase(url);

  const files = readdirSync(seedDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  if (files.length === 0) {
    throw new Error("No seed SQL files found.");
  }
  for (const filename of files) {
    process.stdout.write(`Seeding ${filename} (${host}, ${envLabel})...\n`);
    const status = runPsqlFile(url, join(seedDir, filename), { singleTransaction: true });
    if (status !== 0) {
      process.stderr.write(`Seed file ${filename} failed with exit code ${status}.\n`);
      process.exit(status);
    }
  }

  const verify = runPsqlSql(
    url,
    `SELECT 'products=' || (SELECT count(*) FROM products WHERE status = 'active')
         || ' categories=' || (SELECT count(*) FROM categories)
         || ' variants=' || (SELECT count(*) FROM product_variants)
         || ' inventory=' || (SELECT count(*) FROM inventory_items);`
  );
  if (verify.status !== 0) {
    process.stderr.write(`Seed verification failed: ${verify.stderr}\n`);
    process.exit(verify.status);
  }
  const summary = verify.stdout.trim();
  process.stdout.write(`Seed verification: ${summary}\n`);
  if (!summary.includes("products=20") || !summary.includes("categories=3")) {
    process.stderr.write(
      "Seed verification failed: expected 20 active products and 3 categories.\n"
    );
    process.exit(1);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
