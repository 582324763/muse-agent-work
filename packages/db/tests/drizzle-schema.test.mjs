import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dbRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = readFileSync(join(dbRoot, "migrations", "0001_initial_schema.sql"), "utf8");
const schemaSource = readFileSync(join(dbRoot, "src", "schema.ts"), "utf8");
const clientSource = readFileSync(join(dbRoot, "src", "client.ts"), "utf8");
const dalSource = readFileSync(join(dbRoot, "src", "dal.ts"), "utf8");
const drizzleConfig = readFileSync(join(dbRoot, "drizzle.config.ts"), "utf8");
const migrateScript = readFileSync(join(dbRoot, "scripts", "migrate.mjs"), "utf8");
const dbEnv = readFileSync(join(dbRoot, "scripts", "db-env.mjs"), "utf8");

const REQUIRED_TABLES = [
  "categories",
  "products",
  "product_images",
  "product_variants",
  "inventory_items",
  "inventory_reservations",
  "inventory_movements",
  "carts",
  "cart_items",
  "coupons",
  "coupon_redemptions",
  "shipping_zones",
  "shipping_rules",
  "tax_settings",
  "tax_rate_rules",
  "pricing_config_versions",
  "exchange_rates",
  "orders",
  "order_items",
  "order_events",
  "order_notes",
  "shipments",
  "payments",
  "payment_attempts",
  "webhook_events",
  "refunds",
  "payment_reconciliation_cases",
  "admin_users",
  "audit_logs",
  "email_outbox",
  "idempotency_keys"
];

/** Extract one CREATE TABLE block from the canonical SQL migration. */
function sqlTableBlock(name, source = migration) {
  const start = source.indexOf(`CREATE TABLE ${name} (`);
  assert.notEqual(start, -1, `SQL migration is missing table ${name}`);
  const end = source.indexOf("\n);", start);
  assert.notEqual(end, -1, `SQL migration table ${name} has no closing );`);
  return source.slice(start, end);
}

/** Extract one pgTable(...) block from the Drizzle schema. */
function drizzleTableBlock(name, source = schemaSource) {
  const start = source.indexOf(`"${name}",`);
  assert.notEqual(start, -1, `Drizzle schema is missing table ${name}`);
  const ends = [source.indexOf("\n);", start), source.indexOf("\n});", start)].filter(
    (index) => index !== -1
  );
  assert.ok(ends.length > 0, `Drizzle table ${name} has no closing );`);
  const end = Math.min(...ends);
  return source.slice(start, end);
}

/** Return the SQL expression inside a parenthesized CHECK, honoring quoted literals. */
function balancedCheckExpression(block, openParen) {
  let depth = 0;
  let inString = false;
  for (let index = openParen; index < block.length; index += 1) {
    const char = block[index];
    if (inString) {
      if (char === "'") {
        if (block[index + 1] === "'") index += 1;
        else inString = false;
      }
      continue;
    }
    if (char === "'") {
      inString = true;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) return block.slice(openParen + 1, index);
    }
  }
  assert.fail(`unbalanced CHECK expression in SQL starting at offset ${openParen}`);
}

/** Strip formatting-only whitespace, but preserve every string literal byte. */
function normalizeCheckExpression(expression) {
  let code = "";
  const literals = [];
  for (let index = 0; index < expression.length; index += 1) {
    if (expression[index] !== "'") {
      code += expression[index];
      continue;
    }
    let end = index + 1;
    while (end < expression.length) {
      if (expression[end] === "'") {
        if (expression[end + 1] === "'") {
          end += 2;
          continue;
        }
        break;
      }
      end += 1;
    }
    assert.ok(end < expression.length, `unterminated string literal in CHECK: ${expression}`);
    literals.push(expression.slice(index, end + 1));
    code += `__LUMORA_LITERAL_${literals.length - 1}__`;
    index = end;
  }
  return code
    .replace(/\s+/g, "")
    .replace(/__LUMORA_LITERAL_(\d+)__/g, (_, literalIndex) => literals[Number(literalIndex)]);
}

/** Extract every named and anonymous inline CHECK from one canonical SQL table. */
function extractSqlChecks(table, source = migration) {
  const block = sqlTableBlock(table, source);
  const named = new Map();
  const inline = [];
  for (const match of block.matchAll(/\bCHECK\s*\(/g)) {
    const expression = normalizeCheckExpression(
      balancedCheckExpression(block, match.index + match[0].length - 1)
    );
    const lineStart = block.lastIndexOf("\n", match.index) + 1;
    const prefix = block.slice(lineStart, match.index);
    const namedMatch = /\bCONSTRAINT\s+([a-z0-9_]+)\s+$/.exec(prefix);
    if (namedMatch) {
      assert.ok(!named.has(namedMatch[1]), `duplicate SQL CHECK constraint ${namedMatch[1]}`);
      named.set(namedMatch[1], expression);
    } else {
      const column = /^ {2}([a-z_][a-z0-9_]*)\s/.exec(prefix)?.[1];
      assert.ok(column, `cannot attribute anonymous SQL CHECK in ${table}: ${prefix}`);
      inline.push({ column, expression });
    }
  }
  return { named, inline };
}

/** Expand every Drizzle check("name", sql`...`) in one pgTable, single or multi-line. */
function extractDrizzleChecks(table, source = schemaSource) {
  const block = drizzleTableBlock(table, source);
  const columns = new Map();
  for (const match of block.matchAll(
    /^[ ]{2,4}([a-zA-Z_][a-zA-Z0-9_]*):\s*[a-zA-Z0-9_]+\(\s*"([a-z_][a-z0-9_]*)"\s*[,)]/gm
  )) {
    columns.set(match[1], match[2]);
  }
  const checks = [
    ...block.matchAll(/\bcheck\s*\(\s*"([a-z0-9_]+)"\s*,\s*sql`([\s\S]*?)`\s*\)/g)
  ].map((match) => {
    const raw = match[2].replace(/\\\\/g, "\\");
    const expanded = raw.replace(/\$\{t\.([a-zA-Z0-9_]+)\}/g, (_, property) => {
      assert.ok(
        columns.has(property),
        `${table}.${match[1]} references unknown column property ${property}`
      );
      return columns.get(property);
    });
    assert.doesNotMatch(
      expanded,
      /\$\{t\./,
      `${table}.${match[1]} has an unresolved column interpolation`
    );
    return { name: match[1], expression: normalizeCheckExpression(expanded) };
  });
  const checkCalls = [...block.matchAll(/\bcheck\s*\(/g)].length;
  assert.equal(
    checks.length,
    checkCalls,
    `${table} has unsupported or unparsed check(...) expression(s)`
  );
  return checks;
}

/**
 * Require every table's Drizzle CHECKs to equal the SQL CHECKs 1:1.
 * SQL-named constraints must exist with the exact same name and normalized expression;
 * anonymous inline SQL checks are matched as an exact expression multiset.
 */
function assertDrizzleChecksMatchSql(sqlSource, drizzleSource) {
  const tables = [...sqlSource.matchAll(/^CREATE TABLE ([a-z_]+) \(/gm)].map((m) => m[1]);
  const drizzleTables = [...drizzleSource.matchAll(/pgTable\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(tables.length > 0, "canonical SQL must declare tables");
  assert.deepEqual([...drizzleTables].sort(), [...tables].sort(), "table set differs");

  let sqlCheckCount = 0;
  let drizzleCheckCount = 0;
  for (const table of tables) {
    const { named, inline } = extractSqlChecks(table, sqlSource);
    const drizzle = extractDrizzleChecks(table, drizzleSource);
    const drizzleByName = new Map();
    for (const item of drizzle) {
      assert.ok(
        !drizzleByName.has(item.name),
        `duplicate Drizzle CHECK name ${table}.${item.name}`
      );
      drizzleByName.set(item.name, item);
    }
    for (const [name, expression] of named) {
      assert.ok(
        drizzleByName.has(name),
        `Drizzle schema is missing SQL CHECK constraint ${name} (table ${table})`
      );
      assert.equal(
        drizzleByName.get(name).expression,
        expression,
        `Drizzle CHECK constraint ${name} differs from SQL (table ${table})`
      );
    }

    const remaining = drizzle.filter((item) => !named.has(item.name));
    const missingInline = inline.map((item) => item.expression);
    const unexpectedDrizzle = [];
    for (const item of remaining) {
      const index = missingInline.indexOf(item.expression);
      if (index === -1) unexpectedDrizzle.push(`${table}.${item.name}: ${item.expression}`);
      else missingInline.splice(index, 1);
    }
    assert.deepEqual(
      unexpectedDrizzle,
      [],
      `Drizzle CHECK expressions not present among SQL anonymous inline CHECKs for ${table}`
    );
    assert.deepEqual(
      missingInline,
      [],
      `Drizzle table ${table} is missing SQL anonymous inline CHECK expression(s)`
    );
    sqlCheckCount += named.size + inline.length;
    drizzleCheckCount += drizzle.length;
  }
  assert.equal(drizzleCheckCount, sqlCheckCount, "total CHECK count differs");
  return { tableCount: tables.length, checkCount: sqlCheckCount };
}

test("Drizzle schema declares all 31 SQL tables and all 22 SQL enums", () => {
  const sqlTables = [...migration.matchAll(/^CREATE TABLE ([a-z_]+) \(/gm)].map((m) => m[1]);
  const drizzleTables = [...schemaSource.matchAll(/pgTable\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.equal(sqlTables.length, 31, "canonical SQL must define 31 tables");
  assert.deepEqual([...drizzleTables].sort(), [...sqlTables].sort());
  assert.deepEqual([...drizzleTables].sort(), [...REQUIRED_TABLES].sort());

  const sqlEnums = [...migration.matchAll(/^CREATE TYPE ([a-z_]+) AS ENUM/gm)].map((m) => m[1]);
  const drizzleEnums = [...schemaSource.matchAll(/pgEnum\("([a-z_]+)",/g)].map((m) => m[1]);
  assert.equal(sqlEnums.length, 22, "canonical SQL must define 22 enums");
  assert.deepEqual([...drizzleEnums].sort(), [...sqlEnums].sort());
  assert.doesNotMatch(schemaSource, /admin_sessions?|notification_logs?/i);
});

test("Drizzle schema matches every SQL column with no additions or omissions", () => {
  for (const name of REQUIRED_TABLES) {
    const sqlBlock = sqlTableBlock(name);
    const tsBlock = drizzleTableBlock(name);
    const sqlColumns = [
      ...sqlBlock.matchAll(
        /^[ ]{2}([a-z_]+) (?:uuid|text|integer|boolean|jsonb|timestamptz|char|lum_)/gm
      )
    ].map((m) => m[1]);
    const tsColumns = [
      ...tsBlock.matchAll(
        /^[ ]{2,4}[a-zA-Z_]+: (?:uuid|text|integer|boolean|jsonb|timestamp|char|lum(?:[A-Z][a-z0-9]*)+)\("([a-z_]+)"/gm
      )
    ].map((m) => m[1]);
    assert.ok(sqlColumns.length > 0, `no SQL columns parsed for ${name}`);
    assert.deepEqual([...tsColumns].sort(), [...sqlColumns].sort(), `column mismatch for ${name}`);
  }
});

test("Drizzle schema preserves all SQL named constraints, indexes and checks", () => {
  const namedConstraints = [...migration.matchAll(/^[ ]{2}CONSTRAINT ([a-z0-9_]+)/gm)].map(
    (m) => m[1]
  );
  const namedIndexes = [...migration.matchAll(/^CREATE (?:UNIQUE )?INDEX ([a-z0-9_]+)/gm)].map(
    (m) => m[1]
  );
  for (const name of [...namedConstraints, ...namedIndexes]) {
    assert.ok(
      schemaSource.includes(`"${name}"`),
      `Drizzle schema is missing SQL constraint/index ${name}`
    );
  }
  const checkComparison = assertDrizzleChecksMatchSql(migration, schemaSource);
  assert.equal(checkComparison.tableCount, 31);
  assert.equal(checkComparison.checkCount, 142);
  assert.ok(
    schemaSource.includes(
      "exchange_rates_no_overlap (EXCLUDE USING gist) is declared in 0001_initial_schema.sql"
    ),
    "exclusion constraint must be explicitly delegated to canonical SQL"
  );
  for (const required of [
    "orders_snapshot_formula",
    "orders_snapshot_tax_mode",
    "orders_refund_within_paid",
    "payments_refund_within_amount",
    "coupons_quota",
    "inventory_available_nonnegative",
    "admin_users_argon2id_hash",
    "idempotency_scope_key_unique",
    "idempotency_result_consistency",
    "exchange_rates_interval",
    "tax_settings_one_enabled",
    "payments_one_successful_per_order",
    "webhook_events_provider_event_unique",
    "coupon_redemptions_active_order_unique",
    "inventory_reservations_active_unique"
  ]) {
    assert.ok(schemaSource.includes(`"${required}"`), `missing invariant ${required}`);
  }
});

/** Remove one `property: check("name", sql`...`)` from a copy of the schema text. */
function removeDrizzleCheck(source, name) {
  const markerIndex = source.indexOf(`"${name}"`);
  assert.notEqual(markerIndex, -1, `negative fixture cannot find CHECK ${name}`);
  const checkStart = source.lastIndexOf("check(", markerIndex);
  assert.notEqual(checkStart, -1, `negative fixture cannot find check( for ${name}`);
  let index = checkStart + "check(".length;
  let depth = 1;
  let quote = null;
  while (index < source.length && depth > 0) {
    const char = source[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }
    index += 1;
  }
  assert.equal(depth, 0, `negative fixture found unbalanced check( for ${name}`);
  const propertyStart = source.lastIndexOf("\n", checkStart) + 1;
  const end = source[index] === "," ? index + 1 : index;
  return source.slice(0, propertyStart) + source.slice(end);
}

test("CHECK guard rejects omitted or weakened checks (negative fixtures)", () => {
  const missingProviderPaymentIdLength = removeDrizzleCheck(
    schemaSource,
    "payment_attempts_provider_payment_id_length"
  );
  assert.notEqual(missingProviderPaymentIdLength, schemaSource);
  assert.throws(
    () => assertDrizzleChecksMatchSql(migration, missingProviderPaymentIdLength),
    /payment_attempts is missing SQL anonymous inline CHECK[\s\S]*char_length\(provider_payment_id\)BETWEEN1AND64/
  );

  const missingFailureReasonLength = removeDrizzleCheck(
    schemaSource,
    "payment_attempts_failure_reason_length"
  );
  assert.notEqual(missingFailureReasonLength, schemaSource);
  assert.throws(
    () => assertDrizzleChecksMatchSql(migration, missingFailureReasonLength),
    /payment_attempts is missing SQL anonymous inline CHECK[\s\S]*char_length\(failure_reason_safe_summary\)<=300/
  );

  const weakenedTotalCheck = schemaSource.replace(
    "sql`${t.totalMinor} >= 0`",
    "sql`${t.totalMinor} > 0`"
  );
  assert.notEqual(weakenedTotalCheck, schemaSource);
  assert.throws(
    () => assertDrizzleChecksMatchSql(migration, weakenedTotalCheck),
    /orders\.orders_total_minor_nonnegative: total_minor>0/
  );
});

test("P0/P1 trigger guards and SQL-only protections remain canonical", () => {
  for (const fn of [
    "lum_set_updated_at",
    "lum_block_versioned_config_mutation",
    "lum_block_mutation",
    "lum_block_delete",
    "lum_validate_shipping_zone_countries",
    "lum_block_order_snapshot_mutation",
    "lum_block_payment_fact_mutation",
    "lum_block_refund_fact_mutation"
  ]) {
    assert.ok(migration.includes(`CREATE FUNCTION ${fn}()`), `missing SQL guard function ${fn}`);
  }
  assert.match(migration, /mutable_columns text\[\] := ARRAY\['enabled', 'effective_to'\]/);
  assert.match(migration, /EXCLUDE USING gist/);
  assert.match(migration, /CREATE EXTENSION IF NOT EXISTS btree_gist/);
  for (const table of [
    "shipping_zones",
    "shipping_rules",
    "tax_settings",
    "tax_rate_rules",
    "exchange_rates"
  ]) {
    assert.ok(
      migration.includes(`CREATE TRIGGER ${table}_immutable BEFORE UPDATE OR DELETE ON ${table}`),
      `missing versioned-config immutability trigger on ${table}`
    );
  }
  for (const table of [
    "orders",
    "payments",
    "refunds",
    "shipments",
    "payment_attempts",
    "inventory_movements"
  ]) {
    assert.ok(
      migration.includes(`CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}`),
      `missing DELETE guard on ${table}`
    );
  }
  assert.match(
    drizzleConfig,
    /out: "\.\/migrations"/,
    "Drizzle Kit must read the canonical SQL migrations directory"
  );
  assert.match(drizzleConfig, /schema: "\.\/src\/schema\.ts"/);
  assert.doesNotMatch(
    readFileSync(join(dbRoot, "package.json"), "utf8"),
    /drizzle-kit (push|migrate)/,
    "drizzle-kit push/migrate would bypass lock + checksum migration runner"
  );
});

test("migration atomicity, advisory lock, checksum and db-env guard have no regression", () => {
  assert.match(migrateScript, /acquirePsqlAdvisoryLock\(url, MIGRATION_ADVISORY_LOCK_KEY\)/);
  assert.match(migrateScript, /createHash\("sha256"\)/);
  assert.match(migrateScript, /Migration checksum drift detected/);
  assert.match(migrateScript, /"BEGIN;"/);
  assert.match(migrateScript, /"COMMIT;"/);
  assert.match(migrateScript, /await lock\.release\(\)/);
  assert.match(dbEnv, /pg_advisory_lock\(\$\{lockKey\}\)/);
  assert.match(dbEnv, /pg_advisory_unlock\(\$\{lockKey\}\)/);
  assert.match(dbEnv, /ALLOWED_QUERY_KEYS = new Set\(\["sslmode"\]\)/);
  assert.match(dbEnv, /assertPlainDatabaseName\(database\)/);
  assert.match(dbEnv, /key\.toUpperCase\(\)\.startsWith\("PG"\)/);
});

test("pg.Pool singleton, validated connection and transaction/row-lock usage", () => {
  assert.match(clientSource, /import \{ evaluateDatabaseAccess/);
  assert.match(clientSource, /const target = evaluateDatabaseAccess\(url, env\)/);
  assert.match(clientSource, /new Pool\(config\)/);
  assert.match(clientSource, /drizzle\(pool, \{ schema \}\)/);
  assert.match(clientSource, /SINGLETON_KEY/);
  assert.doesNotMatch(clientSource, /connectionString:/, "raw URL must never reach pg.Pool");
  assert.match(clientSource, /db\.transaction\(/);
  assert.match(clientSource, /SET LOCAL statement_timeout/);
  assert.match(clientSource, /SET LOCAL TRANSACTION ISOLATION LEVEL/);
  assert.match(drizzleConfig, /evaluateDatabaseAccess\(raw, process\.env\)/);
  assert.match(drizzleConfig, /if \(!raw\) return \{ url: "" \}/);

  assert.match(dalSource, /withInventoryRowLock/);
  assert.match(dalSource, /\.for\("update"\)/);
  assert.match(dalSource, /assertUsdSettlement/);
  assert.match(dalSource, /\^LM-\[0-9\]\{8\}-\[0-9\]\{4\}\$/);
  assert.match(dalSource, /Manual tax authority remains in @lumora\/core\/server/);
  assert.doesNotMatch(
    dalSource,
    /stripe\.refunds\.create|createRefund|initiateRefund|refundInventory/i,
    "C-06 forbids DAL-side refund funds calls and auto inventory replenishment"
  );
});
