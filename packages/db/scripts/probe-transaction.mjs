#!/usr/bin/env node
/**
 * T103 transaction driver / row lock / pool compatibility probe (local/test PostgreSQL only).
 *
 * Verifies the prerequisites recorded in ADR-001 §2.3 for interactive transactions:
 *   A. Multi-statement interactive transaction + conditional update + ROLLBACK
 *   B. SELECT ... FOR UPDATE row-lock serialization across two sessions
 *   C. DB-level USD / unique / quota / inventory constraints under rollback
 *   D. Concurrent short transactions (psql session smoke test; application driver is
 *      the bounded pg.Pool singleton in src/client.ts, matching the Codex ruling)
 *
 * Driver selection (Codex ruling: Drizzle + node-postgres/pg.Pool singleton;
 * no production migration execution policy is fixed by T103, C-11 remains Codex):
 *   - Neon HTTP single-shot driver (`neon()`) MUST NOT be used for checkout/webhook/inventory/
 *     coupon paths: those require interactive transactions and row locks.
 *   - src/client.ts provides a bounded pg.Pool (max 5) + Drizzle transaction driver with
 *     statement_timeout and SELECT ... FOR UPDATE; connection strings pass only through
 *     the db-env.mjs non-production guard.
 *   - This probe keeps using the `psql` client directly so row-lock contention is provable
 *     via pg_stat_activity without depending on installed node_modules.
 */

import { assertNonProductionDatabase, runPsqlSession, runPsqlSql } from "./db-env.mjs";

const VARIANT_ID = "40000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "30000000-0000-4000-8000-000000000001";
const DIGEST = "a".repeat(64);

function assertOk(label, result) {
  if (result.status !== 0) {
    throw new Error(`${label} failed (exit ${result.status}): ${result.stderr}`);
  }
  process.stdout.write(`PASS ${label}\n`);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeInteractiveTransaction(url) {
  const result = await runPsqlSession(url, [
    "BEGIN;",
    `SELECT on_hand, reserved FROM inventory_items WHERE variant_id = '${VARIANT_ID}' FOR UPDATE;`,
    `UPDATE inventory_items SET reserved = reserved + 1
       WHERE variant_id = '${VARIANT_ID}' AND on_hand - reserved >= 1;`,
    `DO $$ BEGIN
       IF (SELECT reserved FROM inventory_items WHERE variant_id = '${VARIANT_ID}') <> 1 THEN
         RAISE EXCEPTION 'conditional reserve did not apply';
       END IF;
     END $$;`,
    "ROLLBACK;",
    `DO $$ BEGIN
       IF (SELECT reserved FROM inventory_items WHERE variant_id = '${VARIANT_ID}') <> 0 THEN
         RAISE EXCEPTION 'transaction rollback did not restore inventory';
       END IF;
     END $$;`
  ]);
  assertOk("A. interactive transaction / conditional update / rollback", result);
}

async function probeRowLock(url) {
  const lockSql = `SELECT reserved FROM inventory_items WHERE variant_id = '${VARIANT_ID}' FOR UPDATE;`;
  const holdMs = 1200;
  const holderApp = `lumora-t103-probe-holder-${process.pid}`;
  const waiterApp = `lumora-t103-probe-waiter-${process.pid}`;
  const holder = runPsqlSession(
    url,
    ["BEGIN;", lockSql, `SELECT pg_sleep(${holdMs / 1000});`, "COMMIT;"],
    { applicationName: holderApp }
  );
  await delay(150);
  const waiterStartedAt = Date.now();
  const waiter = runPsqlSession(url, ["BEGIN;", lockSql, "COMMIT;"], {
    timeoutMs: 10_000,
    applicationName: waiterApp
  });
  await delay(250);
  const observed = runPsqlSql(
    url,
    `SELECT count(*) FROM pg_stat_activity
       WHERE datname = current_database()
         AND pid <> pg_backend_pid()
         AND application_name = '${waiterApp}'
         AND wait_event_type = 'Lock' AND state = 'active'
         AND query LIKE '%FOR UPDATE%';`
  );
  if (observed.status !== 0) {
    throw new Error(`B2. wait-event observation failed: ${observed.stderr}`);
  }
  const waitingBackends = Number(observed.stdout.trim());
  if (!Number.isFinite(waitingBackends) || waitingBackends < 1) {
    throw new Error(
      "B2. waiter was not observed blocked on a lock (pg_stat_activity wait_event_type=Lock)"
    );
  }
  const [holderResult, waiterResult] = await Promise.all([holder, waiter]);
  const waiterElapsedMs = Date.now() - waiterStartedAt;
  assertOk("B1. row-lock holder committed", holderResult);
  if (waiterElapsedMs < holdMs - 300) {
    throw new Error(
      `B2. waiter finished in ${waiterElapsedMs}ms without waiting for the holder; lock contention not proven`
    );
  }
  assertOk(
    `B2. concurrent waiter serialized on FOR UPDATE (wait_event_type=Lock, ${waiterElapsedMs}ms)`,
    waiterResult
  );
}

async function probeConstraints(url) {
  const statements = [
    "BEGIN;",
    `DO $$ BEGIN
       BEGIN
         INSERT INTO product_variants (id, product_id, sku, title, price_minor, currency)
         VALUES ('90000000-0000-4000-8000-000000000001', '${PRODUCT_ID}',
                 'LUM-PROBE-EUR', 'Probe EUR', 100, 'EUR');
         RAISE EXCEPTION 'USD CHECK on product_variants was not enforced';
       EXCEPTION WHEN check_violation THEN NULL;
       END;
     END $$;`,
    `DO $$ BEGIN
       BEGIN
         INSERT INTO webhook_events (id, provider, event_id, type, payload_digest)
         VALUES ('90000000-0000-4000-8000-000000000002', 'stripe', 'evt_probe_dup',
                 'checkout.session.completed', '${DIGEST}');
         INSERT INTO webhook_events (id, provider, event_id, type, payload_digest)
         VALUES ('90000000-0000-4000-8000-000000000003', 'stripe', 'evt_probe_dup',
                 'checkout.session.completed', '${DIGEST}');
         RAISE EXCEPTION 'webhook (provider, event_id) unique was not enforced';
       EXCEPTION WHEN unique_violation THEN NULL;
       END;
     END $$;`,
    `DO $$ BEGIN
       BEGIN
         INSERT INTO webhook_events (id, provider, event_id, type, payload_digest)
         VALUES ('90000000-0000-4000-8000-000000000004', 'paypal', 'evt_probe_dup',
                 'checkout.session.completed', '${DIGEST}');
       EXCEPTION WHEN unique_violation THEN
         RAISE EXCEPTION 'webhook uniqueness must be composite (provider, event_id)';
       END;
     END $$;`,
    `DO $$ BEGIN
       BEGIN
         UPDATE inventory_items SET reserved = on_hand + 1 WHERE variant_id = '${VARIANT_ID}';
         RAISE EXCEPTION 'inventory_available_nonnegative was not enforced';
       EXCEPTION WHEN check_violation THEN NULL;
       END;
     END $$;`,
    "ROLLBACK;"
  ];
  const result = await runPsqlSession(url, statements);
  assertOk("C. USD / webhook dedupe / inventory constraints", result);
}

async function probePoolConcurrency(url) {
  const tasks = Array.from({ length: 3 }, (_, index) =>
    runPsqlSession(url, [
      "BEGIN;",
      `SELECT ${index + 1} AS probe_slot, count(*) FROM products;`,
      "COMMIT;"
    ])
  );
  const results = await Promise.all(tasks);
  for (const result of results) {
    assertOk("D. concurrent short transaction (pool/driver pending)", result);
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  const { host, envLabel } = assertNonProductionDatabase(url);
  const version = runPsqlSql(url, "SHOW server_version;");
  if (version.status !== 0) {
    throw new Error(`Cannot connect to local/test PostgreSQL: ${version.stderr}`);
  }
  process.stdout.write(
    `T103 driver probe target: ${host} (${envLabel}), PostgreSQL ${version.stdout.trim()}\n`
  );
  await probeInteractiveTransaction(url);
  await probeRowLock(url);
  await probeConstraints(url);
  await probePoolConcurrency(url);
  process.stdout.write("T103 driver probe: ALL CHECKS PASSED (local/test only).\n");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
