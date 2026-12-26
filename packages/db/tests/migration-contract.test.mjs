import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildPsqlInvocation, evaluateDatabaseAccess } from "../scripts/db-env.mjs";
import * as dbEnvModule from "../scripts/db-env.mjs";

const dbRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(dbRoot, "..", "..");
const migrationsDir = join(dbRoot, "migrations");
const readSql = (path) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
const migration = readSql(join(migrationsDir, "0001_initial_schema.sql"));
const hardenedMigrationName = "0002_harden_fact_triggers.sql";
const hardenedMigration = readSql(join(migrationsDir, hardenedMigrationName));
const seed = readSql(join(dbRoot, "seed", "0001_seed_catalog.sql"));
const dbEnvScript = readFileSync(join(dbRoot, "scripts", "db-env.mjs"), "utf8");
const migrateScript = readFileSync(join(dbRoot, "scripts", "migrate.mjs"), "utf8");
const verifyScript = readFileSync(join(dbRoot, "scripts", "verify-runtime.mjs"), "utf8");
const negativeSql = readSql(join(dbRoot, "tests", "negative-contract.sql"));
const rootPackage = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
const corePackage = JSON.parse(
  readFileSync(join(repoRoot, "packages", "core", "package.json"), "utf8")
);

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

const USD_MONEY_TABLES = [
  "product_variants",
  "shipping_rules",
  "coupon_redemptions",
  "orders",
  "order_items",
  "payments",
  "refunds"
];

const VERSIONED_CONFIG_TABLES = [
  "shipping_zones",
  "shipping_rules",
  "tax_settings",
  "tax_rate_rules",
  "exchange_rates"
];

const IMMUTABLE_FACT_TABLES = [
  "orders",
  "payments",
  "refunds",
  "shipments",
  "payment_attempts",
  "inventory_movements"
];

test("migration defines all contract tables", () => {
  for (const table of REQUIRED_TABLES) {
    assert.match(migration, new RegExp(`CREATE TABLE ${table} \\(`), `missing table ${table}`);
  }
  assert.doesNotMatch(
    migration,
    /CREATE TABLE admin_sessions?\s*\(/i,
    "C-07 forbids DB admin sessions"
  );
  assert.doesNotMatch(
    migration,
    /CREATE TABLE notification_logs?\s*\(/i,
    "C-10 uses email_outbox only"
  );
});

test("USD settlement invariant and formula enforced by DB CHECK", () => {
  for (const table of USD_MONEY_TABLES) {
    const block = migration.slice(migration.indexOf(`CREATE TABLE ${table} (`));
    const nextTable = block.indexOf("\nCREATE TABLE ");
    const section = nextTable === -1 ? block : block.slice(0, nextTable);
    assert.match(
      section,
      /currency text NOT NULL CHECK \(currency = 'USD'\)/,
      `${table} lacks USD CHECK`
    );
  }
  assert.match(migration, /CONSTRAINT orders_snapshot_formula CHECK/);
  assert.match(migration, /CONSTRAINT orders_refund_within_paid CHECK/);
  assert.match(migration, /CONSTRAINT payments_refund_within_amount CHECK/);
  assert.match(migration, /CONSTRAINT coupons_quota CHECK/);
  assert.match(migration, /CONSTRAINT inventory_available_nonnegative CHECK/);
});

test("idempotency, dedupe, versioned config and outbox constraints exist", () => {
  for (const name of [
    "webhook_events_provider_event_unique",
    "payments_provider_fact_unique",
    "payments_one_successful_per_order",
    "refunds_provider_refund_unique",
    "idempotency_scope_key_unique",
    "exchange_rates_no_overlap",
    "tax_settings_one_enabled",
    "coupon_redemptions_active_order_unique",
    "inventory_reservations_active_unique"
  ]) {
    assert.ok(migration.includes(name), `missing constraint/index ${name}`);
  }
  assert.match(migration, /dedupe_key text NOT NULL UNIQUE/);
  assert.match(migration, /CREATE EXTENSION IF NOT EXISTS btree_gist/);
  for (const trigger of [
    "orders_snapshot_immutable",
    "order_items_immutable",
    "payments_fact_immutable",
    "refunds_fact_immutable",
    "shipping_zones_immutable",
    "shipping_rules_immutable",
    "tax_settings_immutable",
    "tax_rate_rules_immutable",
    "exchange_rates_immutable",
    "pricing_config_versions_immutable",
    "audit_logs_append_only"
  ]) {
    assert.ok(migration.includes(trigger), `missing trigger ${trigger}`);
  }
});

test("P0-1 versioned config guard uses an exhaustive column whitelist", () => {
  const guard = migration.slice(
    migration.indexOf("CREATE FUNCTION lum_block_versioned_config_mutation()"),
    migration.indexOf("CREATE FUNCTION lum_block_mutation()")
  );
  assert.match(guard, /mutable_columns text\[\] := ARRAY\['enabled', 'effective_to'\]/);
  assert.match(guard, /to_jsonb\(OLD\)/);
  assert.match(guard, /to_jsonb\(NEW\)/);
  assert.match(guard, /jsonb_object_keys\(old_row\)/);
  assert.match(guard, /IS DISTINCT FROM/);
  assert.match(guard, /\(old_row ->> 'enabled'\) = 'true' AND \(new_row ->> 'enabled'\) = 'false'/);
  assert.match(guard, /jsonb_typeof\(old_row -> 'effective_to'\) <> 'null'/);
  assert.match(guard, /NEW\.effective_from < \(new_row ->> 'effective_to'\)::timestamptz/);
  assert.match(guard, /TG_OP = 'DELETE'/);
  for (const table of VERSIONED_CONFIG_TABLES) {
    assert.ok(
      migration.includes(`CREATE TRIGGER ${table}_immutable BEFORE UPDATE OR DELETE ON ${table}`),
      `missing versioned config trigger on ${table}`
    );
  }
  assert.ok(
    migration.includes(
      "CREATE TRIGGER shipping_zones_countries_iso BEFORE INSERT OR UPDATE ON shipping_zones"
    ),
    "country code validation must cover UPDATE"
  );
  for (const mutation of [
    "UPDATE exchange_rates SET rate =",
    "UPDATE tax_rate_rules SET rate_bp =",
    "UPDATE shipping_rules SET fixed_rate_minor =",
    "UPDATE tax_settings SET mode =",
    "UPDATE shipping_zones SET name =",
    "UPDATE shipping_zones SET countries = ARRAY['us']::text[]"
  ]) {
    assert.ok(negativeSql.includes(mutation), `missing P0-1 negative SQL: ${mutation}`);
  }
});

test("P1-1 immutable fact tables block physical DELETE", () => {
  assert.match(migration, /CREATE FUNCTION lum_block_delete\(\) RETURNS trigger/);
  for (const table of IMMUTABLE_FACT_TABLES) {
    assert.ok(
      migration.includes(`CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}`),
      `missing DELETE guard on ${table}`
    );
    assert.ok(
      negativeSql.includes(`DELETE FROM ${table}`),
      `missing DELETE negative SQL for ${table}`
    );
  }
});

test("P2-5 0002 migration hardens immutable fact triggers against primary-key rewrites", () => {
  const sqlFiles = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  assert.ok(sqlFiles.includes(hardenedMigrationName), "0002 hardening migration must exist");
  assert.ok(
    sqlFiles.indexOf("0001_initial_schema.sql") < sqlFiles.indexOf(hardenedMigrationName),
    "0002 must sort after 0001 so the runner applies it later"
  );
  assert.doesNotMatch(hardenedMigration, /CREATE FUNCTION /, "redefinitions must use OR REPLACE");
  assert.doesNotMatch(hardenedMigration, /CREATE TRIGGER|CREATE TABLE/i);

  for (const { name, message } of [
    {
      name: "lum_block_order_snapshot_mutation",
      message: "Frozen order snapshot and confirmed order state cannot be rewritten"
    },
    {
      name: "lum_block_payment_fact_mutation",
      message: "Confirmed payment fact fields cannot be rewritten"
    },
    {
      name: "lum_block_refund_fact_mutation",
      message: "Recorded refund fact fields cannot be rewritten"
    }
  ]) {
    const header = `CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger`;
    const start = hardenedMigration.indexOf(header);
    assert.ok(start >= 0, `0002 must replace ${name}`);
    const block = hardenedMigration.slice(start, hardenedMigration.indexOf("$$;", start) + 3);
    const idGuard =
      "  IF NEW.id IS DISTINCT FROM OLD.id THEN\n" +
      `    RAISE EXCEPTION '${message}';\n` +
      "  END IF;\n";
    assert.ok(block.includes(idGuard), `${name} must reject NEW.id IS DISTINCT FROM OLD.id`);

    const originalStart = migration.indexOf(`CREATE FUNCTION ${name}() RETURNS trigger`);
    assert.ok(originalStart >= 0, `0001 must keep the original ${name}`);
    const original = migration.slice(originalStart, migration.indexOf("$$;", originalStart) + 3);
    const rewritten = block
      .replace(header, header.replace("CREATE OR REPLACE ", "CREATE "))
      .replace(idGuard, "");
    assert.equal(rewritten, original, `${name} must keep 0001 logic apart from the id guard`);
  }

  for (const table of ["orders", "payments", "refunds"]) {
    assert.ok(
      negativeSql.includes(`UPDATE ${table} SET id =`),
      `missing P2-5 negative SQL for ${table}.id`
    );
  }
});

test("P1-2 migration is atomic, advisory-locked and sha256 drift-checked", () => {
  assert.match(migrateScript, /acquirePsqlAdvisoryLock\(url, MIGRATION_ADVISORY_LOCK_KEY\)/);
  assert.match(migrateScript, /createHash\("sha256"\)/);
  assert.match(migrateScript, /Migration checksum drift detected/);
  assert.match(migrateScript, /"BEGIN;",/);
  assert.match(migrateScript, /INSERT INTO schema_migrations/);
  assert.match(migrateScript, /"COMMIT;"/);
  assert.match(migrateScript, /await lock\.release\(\)/);
  const dbEnv = readFileSync(join(dbRoot, "scripts", "db-env.mjs"), "utf8");
  assert.match(dbEnv, /pg_advisory_lock\(\$\{lockKey\}\)/);
  assert.match(dbEnv, /pg_advisory_unlock\(\$\{lockKey\}\)/);
  assert.match(dbEnv, /SET statement_timeout = \$\{Math\.floor\(timeoutMs\)\}/);
  assert.match(dbEnv, /Timed out acquiring advisory lock/);
  const probeScript = readFileSync(join(dbRoot, "scripts", "probe-transaction.mjs"), "utf8");
  assert.match(probeScript, /datname = current_database\(\)/);
  assert.match(probeScript, /application_name = '\$\{waiterApp\}'/);
});

const LOCAL_URL = "postgres://u:p@localhost:5432/lumora_test";
const LOOPBACK_V6_URL = "postgres://u:p@[::1]:5432/lumora_test";
const NEON_URL =
  "postgres://u:p@ep-cool-forest-123456.us-east-2.aws.neon.tech/neondb?sslmode=require";

test("P1-3 guard allows loopback by default and rejects preview / prod", () => {
  assert.equal(evaluateDatabaseAccess(LOCAL_URL, {}).remote, false);
  assert.equal(evaluateDatabaseAccess(LOOPBACK_V6_URL, {}).remote, false);
  assert.equal(
    evaluateDatabaseAccess("postgres://u:p@127.0.0.1:5432/lumora_dev", {
      LUMORA_DB_ENV: "dev"
    }).envLabel,
    "dev"
  );
  assert.throws(
    () => evaluateDatabaseAccess(LOCAL_URL, { LUMORA_DB_ENV: "preview" }),
    /preview is refused/
  );
  assert.throws(
    () => evaluateDatabaseAccess("postgres://u:p@localhost/lumora_prod", {}),
    /Production database connections are refused/
  );
});

test("P1-3 guard refuses external host + local/dev, Neon + dev and unapproved remote test", () => {
  assert.throws(
    () => evaluateDatabaseAccess(NEON_URL, { LUMORA_DB_ENV: "dev" }),
    /External database host/
  );
  assert.throws(
    () =>
      evaluateDatabaseAccess("postgres://u:p@db.example.com/lumora_local", {
        LUMORA_DB_ENV: "local"
      }),
    /External database host/
  );
  assert.throws(() => evaluateDatabaseAccess(NEON_URL, { LUMORA_DB_ENV: "test" }), /opt-in/);
  assert.throws(
    () =>
      evaluateDatabaseAccess(NEON_URL, {
        LUMORA_DB_ENV: "test",
        LUMORA_DB_ALLOW_REMOTE_TEST: "1"
      }),
    /not in LUMORA_DB_REMOTE_TEST_ALLOWLIST/
  );
  assert.throws(
    () =>
      evaluateDatabaseAccess(NEON_URL, {
        LUMORA_DB_ENV: "test",
        LUMORA_DB_ALLOW_REMOTE_TEST: "1",
        LUMORA_DB_REMOTE_TEST_ALLOWLIST: "ep-cool-forest-123456.us-east-2.aws.neon.tech:otherdb"
      }),
    /not in LUMORA_DB_REMOTE_TEST_ALLOWLIST/
  );
  const allowed = evaluateDatabaseAccess(NEON_URL, {
    LUMORA_DB_ENV: "test",
    LUMORA_DB_ALLOW_REMOTE_TEST: "1",
    LUMORA_DB_REMOTE_TEST_ALLOWLIST: "ep-cool-forest-123456.us-east-2.aws.neon.tech:neondb"
  });
  assert.equal(allowed.remote, true);
  assert.equal(allowed.envLabel, "test");
});

test("P1-A guard rejects libpq override query parameters and fragments", () => {
  const loopback = "postgres://u:p@127.0.0.1:5432/lumora_local";
  const forbiddenQueries = [
    "hostaddr=203.0.113.10",
    "host=203.0.113.10",
    "dbname=lumora_prod",
    "service=prod",
    "port=6543",
    "user=postgres",
    "options=-c%20search_path%3Dpublic",
    "sslmode=require&hostaddr=203.0.113.10",
    "hostaddr=203.0.113.10&dbname=lumora_local",
    "sslmode=require&sslmode=disable"
  ];
  for (const query of forbiddenQueries) {
    assert.throws(
      () => evaluateDatabaseAccess(`${loopback}?${query}`, {}),
      /not allowed|must not be repeated/,
      `query ?${query} must be refused`
    );
  }
  assert.throws(() => evaluateDatabaseAccess(`${loopback}?`, {}), /query string is empty/);
  assert.throws(
    () => evaluateDatabaseAccess(`${loopback}?sslmode=require#fragment`, {}),
    /fragment/
  );
  assert.throws(
    () =>
      evaluateDatabaseAccess(`${loopback}?hostaddr=203.0.113.10&dbname=lumora_prod`, {
        LUMORA_DB_ENV: "test",
        LUMORA_DB_ALLOW_REMOTE_TEST: "1",
        LUMORA_DB_REMOTE_TEST_ALLOWLIST: "203.0.113.10:lumora_prod"
      }),
    /not allowed/
  );
  const allowed = evaluateDatabaseAccess(`${loopback}?sslmode=require`, {});
  assert.equal(allowed.remote, false);
  assert.equal(allowed.host, "127.0.0.1");
  assert.equal(allowed.database, "lumora_local");
  assert.equal(allowed.sslmode, "require");
});

test("P1-A guard rejects conninfo-shaped database names, percent-encoded or literal", () => {
  const loopback = "postgres://u:p@127.0.0.1:5432";
  const reproductionUrl = `${loopback}/hostaddr%3D203.0.113.10%20dbname%3Dpostgres%20connect_timeout%3D1?sslmode=disable`;
  assert.throws(() => evaluateDatabaseAccess(reproductionUrl, {}), /plain identifier/);
  assert.throws(() => buildPsqlInvocation(reproductionUrl, []), /plain identifier/);

  const conninfoNames = [
    "hostaddr%3D203.0.113.10",
    "lumora%3Dtest",
    "lumora=test",
    "dbname%3Dpostgres%20host%3Devil.example",
    "lumora%20test",
    "lumora%09test",
    "lumora%0Atest",
    "lumora%0Dtest",
    "lumora test",
    "postgres%3A%2F%2Fevil.example%2Fdb",
    "postgresql%3A%2F%2Fuser%3Ap%40evil.example%2Fdb",
    "POSTGRESQL%3A%2F%2Fevil.example%2Fdb",
    "postgres%3A%2F%2Fhostaddr%3D203.0.113.10"
  ];
  for (const name of conninfoNames) {
    assert.throws(
      () => evaluateDatabaseAccess(`${loopback}/${name}`, {}),
      /plain identifier/,
      `database name ${name} must be refused`
    );
  }

  const remoteConninfo = "postgres://u:p@db.example.com/hostaddr%3D203.0.113.10?sslmode=disable";
  assert.throws(
    () =>
      evaluateDatabaseAccess(remoteConninfo, {
        LUMORA_DB_ENV: "test",
        LUMORA_DB_ALLOW_REMOTE_TEST: "1",
        LUMORA_DB_REMOTE_TEST_ALLOWLIST: "db.example.com:hostaddr=203.0.113.10"
      }),
    /plain identifier/
  );

  for (const [name, expected] of [
    ["lumora_test", "lumora_test"],
    ["lumora-local-2026", "lumora-local-2026"],
    ["lumora.test", "lumora.test"],
    ["LumoraLocal1", "LumoraLocal1"]
  ]) {
    assert.equal(evaluateDatabaseAccess(`${loopback}/${name}`, {}).database, expected);
  }
  const normal = evaluateDatabaseAccess(`${loopback}/lumora_local?sslmode=require`, {});
  assert.equal(normal.remote, false);
  assert.equal(normal.database, "lumora_local");
  assert.equal(normal.sslmode, "require");
});

test("P1-A psql invocation never forwards the raw URL and scrubs PG* overrides", () => {
  const hostileEnv = {
    PATH: "/usr/bin",
    DATABASE_URL: "postgres://u:p@203.0.113.10:5432/lumora_prod?sslmode=disable",
    database_url: "postgres://u:p@203.0.113.10:5432/lumora_prod?sslmode=disable",
    PGHOST: "203.0.113.10",
    PGHOSTADDR: "203.0.113.10",
    PGSERVICE: "prod",
    PGSERVICEFILE: "C:/evil/pg_service.conf",
    PGSYSCONFDIR: "C:/evil",
    PGDATABASE: "lumora_prod",
    PGUSER: "postgres",
    PGPASSWORD: "wrong",
    PGPORT: "6543",
    PGOPTIONS: "-c search_path=evil"
  };
  const invocation = buildPsqlInvocation(
    "postgres://app:s%40cret@127.0.0.1:5432/lumora_local?sslmode=require",
    ["-A", "-t"],
    { env: hostileEnv }
  );
  assert.ok(
    invocation.args.every(
      (arg) => !arg.includes("postgres://") && !arg.includes("s%40cret") && !arg.includes("s@cret")
    ),
    "raw URL or credentials must never appear in psql argv"
  );
  const argAfter = (flag) => invocation.args[invocation.args.indexOf(flag) + 1];
  assert.equal(argAfter("-h"), "127.0.0.1");
  assert.equal(argAfter("-p"), "5432");
  assert.equal(argAfter("-d"), "lumora_local");
  assert.equal(argAfter("-U"), "app");
  assert.deepEqual(invocation.args.slice(-2), ["-A", "-t"]);
  for (const key of Object.keys(hostileEnv)) {
    if (key === "PATH" || key === "PGPASSWORD") continue;
    assert.equal(invocation.env[key], undefined, `${key} must not reach psql`);
  }
  assert.equal(invocation.env.DATABASE_URL, undefined, "DATABASE_URL must not reach psql");
  assert.equal(invocation.env.database_url, undefined, "database_url must not reach psql");
  assert.equal(invocation.env.PATH, "/usr/bin");
  assert.equal(invocation.env.PGPASSWORD, "s@cret");
  assert.equal(invocation.env.PGSSLMODE, "require");
  assert.throws(
    () =>
      buildPsqlInvocation(
        "postgres://u:p@127.0.0.1:5432/lumora_local?hostaddr=203.0.113.10&dbname=lumora_prod",
        [],
        { env: hostileEnv }
      ),
    /not allowed/
  );
});

test("P1-4 runtime acceptance script wires idempotent reruns and negative SQL", () => {
  assert.equal(rootPackage.scripts["db:verify"], "node packages/db/scripts/verify-runtime.mjs");
  assert.match(verifyScript, /for \(const pass of \[1, 2\]\)/);
  assert.match(verifyScript, /runPsqlFile\(url, negativeSql\)/);
  assert.match(verifyScript, /PostgreSQL 16 is required/);
  for (const phrase of [
    "NEGATIVE_TEST_FAILED",
    "illegal order status transition",
    "non-USD",
    "over-inventory",
    "duplicate webhook"
  ]) {
    assert.ok(
      negativeSql.toLowerCase().includes(phrase.toLowerCase()),
      `missing runtime negative case: ${phrase}`
    );
  }
});

test("P1-4 runPsqlSql sends SQL over stdin instead of the Windows-limited argv", () => {
  const start = dbEnvScript.indexOf("export function runPsqlSql(");
  assert.ok(start >= 0, "runPsqlSql must remain exported");
  const end = dbEnvScript.indexOf("export function runPsqlSession(", start);
  assert.ok(end > start, "runPsqlSql body must be statically inspectable");
  const body = dbEnvScript.slice(start, end);
  assert.doesNotMatch(
    body,
    /"-c",\s*sql/,
    "large migrations must not be passed through CreateProcess argv"
  );
  assert.match(body, /input:\s*sql/);
  assert.match(body, /stdio:\s*\["pipe",\s*"pipe",\s*"pipe"\]/);
  const { args } = buildPsqlInvocation("postgresql://lumora_local@127.0.0.1:5432/lumora_test");
  assert.ok(args.includes("-q") && args.includes("-v") && args.includes("ON_ERROR_STOP=1"));
});

test("P2 checks: 8-digit FX rate, Argon2id hash and no CA-bound seed tax rule", () => {
  assert.ok(
    migration.includes("rate ~ '^(0\\.0*[1-9][0-9]{0,7}|[1-9][0-9]*(\\.[0-9]{1,8})?)$'"),
    "exchange_rates.rate CHECK must mirror core 8-fraction-digit contract"
  );
  assert.ok(migration.includes("CONSTRAINT admin_users_argon2id_hash CHECK"));
  assert.ok(migration.includes("^\\$argon2id\\$v=19\\$m="));
  assert.ok(seed.includes("'manual', NULL, NULL,"), "seed must not bind a state-specific tax rule");
});

test("seed contains 20 active products across 3 categories and no admin credentials", () => {
  const firstCte = seed.slice(seed.indexOf("catalog_seed("), seed.indexOf("),\nseed_rows AS"));
  const rows = [...firstCte.matchAll(/^\s*\(\d+,\s*'([a-z0-9-]+)'/gm)];
  assert.equal(rows.length, 20, "expected 20 catalog seed rows");
  assert.equal(new Set(rows.map((row) => row[1])).size, 20, "slug uniqueness");
  assert.ok(seed.includes("'scents', 'Home Scents'"));
  assert.ok(seed.includes("'storage', 'Home Storage'"));
  assert.ok(seed.includes("'desk', 'Desk Objects'"));
  assert.ok(seed.includes("INSERT INTO exchange_rates"));
  assert.ok(seed.includes("INSERT INTO pricing_config_versions"));
  assert.doesNotMatch(seed, /INSERT INTO email_outbox/i);
  assert.doesNotMatch(seed, /INSERT INTO admin_users/i, "C-07 forbids default admin seed");
  assert.doesNotMatch(seed, /password_hash\s*\)/i, "seed must not contain password hashes");
});

test("root scripts are wired without changing frozen dependencies", () => {
  assert.equal(rootPackage.scripts["db:migrate"], "node packages/db/scripts/migrate.mjs");
  assert.equal(rootPackage.scripts["db:seed"], "node packages/db/scripts/seed.mjs");
  assert.equal(rootPackage.scripts["db:probe"], "node packages/db/scripts/probe-transaction.mjs");
  assert.equal(
    rootPackage.scripts["db:check"],
    "node --test packages/db/tests/migration-contract.test.mjs packages/db/tests/drizzle-schema.test.mjs packages/db/tests/manifest-contract.test.mjs"
  );
  assert.equal(
    corePackage.version,
    "0.2.0-contract-v2",
    "frozen core contract v2 must not be modified"
  );
  const coreOrderContract = readFileSync(
    join(repoRoot, "packages", "core", "src", "contracts", "order.ts"),
    "utf8"
  );
  assert.match(coreOrderContract, /export const OrderV2Schema/);
  assert.match(coreOrderContract, /export const OrderItemV2Schema/);
  const corePricingContract = readFileSync(
    join(repoRoot, "packages", "core", "src", "contracts", "pricing.ts"),
    "utf8"
  );
  assert.match(
    corePricingContract,
    /DISCOUNT_ALLOCATION_RULE_V2 = "hamilton-largest-remainder-bigint"/
  );
  assert.equal(rootPackage.devDependencies.drizzle, undefined);
  assert.equal(rootPackage.devDependencies.pg, undefined);
});

test("all db scripts pass node --check static syntax validation", () => {
  for (const name of [
    "db-env.mjs",
    "migrate.mjs",
    "seed.mjs",
    "probe-transaction.mjs",
    "verify-runtime.mjs",
    "refuse-drizzle-generate.mjs"
  ]) {
    const result = spawnSync(process.execPath, ["--check", join(dbRoot, "scripts", name)], {
      encoding: "utf8"
    });
    assert.equal(result.status, 0, `${name} syntax error: ${result.stderr}`);
  }
});

/** Load the real TypeScript client module without needing a built dist artifact. */
function loadClientModule() {
  const source = readFileSync(join(dbRoot, "src", "client.ts"), "utf8");
  const requireFromDb = createRequire(join(dbRoot, "package.json"));
  const typescript = requireFromDb("typescript");
  const transpiled = typescript.transpileModule(source, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  });
  assert.equal(
    transpiled.diagnostics?.length ?? 0,
    0,
    "client.ts must transpile without diagnostics for the hostile PG* test"
  );
  const requireFromClient = createRequire(join(dbRoot, "src", "client.ts"));
  const testRequire = (specifier) => {
    if (specifier === "./schema.js" || specifier === "./schema") return {};
    if (specifier === "../scripts/db-env.mjs") return dbEnvModule;
    return requireFromClient(specifier);
  };
  const loaded = { exports: {} };
  new Function("require", "module", "exports", transpiled.outputText)(
    testRequire,
    loaded,
    loaded.exports
  );
  const pg = requireFromDb("pg");
  return { buildPoolConfig: loaded.exports.buildPoolConfig, PgClient: pg.Client, PgPool: pg.Pool };
}

test("P1-2 hostile PG* environment cannot reach the final pg.Client or pg.Pool config", async () => {
  const { buildPoolConfig, PgClient, PgPool } = loadClientModule();
  const explicitUrl =
    "postgresql://lumora_url_user:lumora_url_password@127.0.0.1:55432/lumora_test";
  const hostile = {
    PGUSER: "hostile_pguser_from_env",
    PGPASSWORD: "hostile_pgpassword_from_env",
    PGOPTIONS: "-c search_path=hostile_env_schema",
    PGAPPNAME: "hostile_app_from_env",
    PGHOST: "192.0.2.44",
    PGPORT: "6543",
    PGDATABASE: "hostile_db_from_env",
    PGCONNECT_TIMEOUT: "777",
    PGCLIENTENCODING: "LATIN1",
    PGBINARY: "true",
    PGREPLICATION: "database",
    PGSSLMODE: "require"
  };
  const saved = new Map(
    Object.keys(process.env)
      .filter((key) => key.toUpperCase().startsWith("PG"))
      .map((key) => [key, process.env[key]])
  );
  try {
    for (const [key, value] of Object.entries(hostile)) process.env[key] = value;

    const { config } = buildPoolConfig(explicitUrl, process.env);
    assert.equal(config.user, "lumora_url_user");
    assert.equal(config.password, "lumora_url_password");
    assert.equal(config.options, "-c search_path=public");
    assert.equal(config.application_name, "lumora-db");
    assert.equal(config.host, "127.0.0.1");
    assert.equal(config.port, 55432);
    assert.equal(config.database, "lumora_test");
    assert.equal(config.ssl, false);
    assert.equal(config.client_encoding, "UTF8");
    assert.equal(config.binary, false);
    assert.equal(config.replication, false);
    assert.equal(config.connectionTimeoutMillis, 5000);
    assert.equal(config.statement_timeout, 10000);

    const pool = new PgPool(config);
    try {
      const FinalClient = pool.options.Client;
      assert.ok(FinalClient, "pool must use the explicit env-isolated Client implementation");
      assert.notEqual(FinalClient, PgClient);
      const client = new FinalClient(pool.options);
      const parameters = client.connectionParameters;
      assert.equal(client.user, "lumora_url_user");
      assert.equal(parameters.password, "lumora_url_password");
      assert.equal(parameters.user, "lumora_url_user");
      assert.equal(parameters.options, "-c search_path=public");
      assert.equal(parameters.application_name, "lumora-db");
      assert.equal(parameters.host, "127.0.0.1");
      assert.equal(parameters.port, 55432);
      assert.equal(parameters.database, "lumora_test");
      assert.equal(parameters.ssl, false);
      assert.equal(parameters.client_encoding, "UTF8");
      assert.equal(parameters.binary, false);
      // pg's `config.replication || PGREPLICATION || default` falls through
      // an explicit false to the (neutralized) default: undefined means off.
      assert.equal(parameters.replication, undefined);
      assert.equal(client.replication, undefined);
      assert.equal(pool.options.replication, false);
      assert.equal(parameters.connect_timeout, 5);
      assert.equal(process.env.PGOPTIONS, "-c search_path=hostile_env_schema");
    } finally {
      await pool.end();
    }

    assert.throws(
      () => buildPoolConfig("postgresql://127.0.0.1:55432/lumora_test", process.env),
      /explicit host, database, user and password/
    );
    assert.throws(
      () =>
        buildPoolConfig("postgresql://lumora_url_user@127.0.0.1:55432/lumora_test", process.env),
      /explicit host, database, user and password/
    );

    /**
     * Windows environment names are case-insensitive and keep the case of the
     * first assignment, so each casing is applied to a cleared PG* slate: the
     * scrubber itself must ignore case before pg.Client reads its env fallback.
     */
    for (const [label, caseHostile] of [
      ["lowercase", { pgbinary: "true", pgreplication: "database" }],
      ["mixed-case", { PgBinary: "true", PgReplication: "database" }]
    ]) {
      for (const key of Object.keys(process.env)) {
        if (key.toUpperCase().startsWith("PG")) delete process.env[key];
      }
      for (const [key, value] of Object.entries(caseHostile)) process.env[key] = value;
      try {
        const { config: caseConfig } = buildPoolConfig(explicitUrl, process.env);
        const casePool = new PgPool(caseConfig);
        try {
          const FinalClient = casePool.options.Client;
          assert.ok(FinalClient, `${label}: pool must use the explicit env-isolated Client`);
          const client = new FinalClient(casePool.options);
          const parameters = client.connectionParameters;
          assert.notEqual(parameters.binary, "true", `${label}: PG binary reached final Client`);
          assert.notEqual(
            parameters.replication,
            "database",
            `${label}: PG replication reached final Client`
          );
          assert.equal(parameters.binary, false);
          assert.equal(parameters.replication, undefined);
          assert.equal(client.replication, undefined);
          assert.equal(process.env[Object.keys(caseHostile)[0]], "true");
        } finally {
          await casePool.end();
        }
      } finally {
        for (const key of Object.keys(caseHostile)) delete process.env[key];
      }
    }
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
