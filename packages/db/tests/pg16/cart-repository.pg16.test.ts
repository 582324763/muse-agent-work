import { createHash, randomBytes } from "node:crypto";
import process from "node:process";
import type { Pool, QueryResultRow } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCartService, setCatalogRepository } from "@lumora/core/server";
import {
  DbCartRepository,
  DbCatalogRepository,
  closePool,
  getPool,
  registerDbCartRepository
} from "../../src/index.js";

/** P1-6: production repositories + CartService on real PostgreSQL 16; no skip/mock; run after db:verify. */
const VARIANT_A = "40000000-0000-4000-8000-000000000001";
const VARIANT_B = "40000000-0000-4000-8000-000000000002";
const GHOST_VARIANT = "4fffffff-ffff-4fff-8fff-ffffffffffff";
const PRICE_A_MINOR = 2400;
const PRICE_B_MINOR = 2600;
const TEST_TIMEOUT_MS = 60_000;
const CORE = ["carts", "cart_items", "orders", "payments", "webhook_events", "inventory_items"];
const UNTOUCHED = [...CORE.slice(2), "products", "email_outbox"];
let pool: Pool;
type CartSnapshotRows = { carts: Record<string, unknown>[]; items: Record<string, unknown>[] };
function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
/** Raw cookie-shaped token (64 hex chars, as minted by the API) plus its stored hash. */
function mintToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("hex");
  return { raw, hash: sha256(raw) };
}
async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  return (await pool.query<T, unknown[]>(sql, params)).rows;
}
async function itemsFor(hash: string): Promise<{ variantId: string; quantity: number }[]> {
  return query(
    `SELECT ci.variant_id AS "variantId", ci.quantity
       FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
      WHERE c.token_hash = $1 ORDER BY ci.variant_id`,
    [hash]
  );
}
async function cartRowsFor(hash: string): Promise<{ id: string; tokenHash: string }[]> {
  return query(
    `SELECT id, token_hash AS "tokenHash" FROM carts WHERE token_hash = $1 ORDER BY id`,
    [hash]
  );
}
/** Raw rows of carts + cart_items for one token hash, timestamps included. */
async function cartState(hash: string): Promise<CartSnapshotRows> {
  const carts = await query<Record<string, unknown>>(
    `SELECT id, token_hash, coupon_code, expires_at, created_at, updated_at
       FROM carts WHERE token_hash = $1 ORDER BY id`,
    [hash]
  );
  const items = await query<Record<string, unknown>>(
    `SELECT ci.cart_id, ci.variant_id, ci.quantity, ci.created_at, ci.updated_at
       FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
      WHERE c.token_hash = $1 ORDER BY ci.cart_id, ci.variant_id`,
    [hash]
  );
  return { carts, items };
}
async function publicTableNames(): Promise<string[]> {
  const rows = await query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
  );
  return rows.map((row) => row.table_name);
}
/** Digest of every public table: row count plus md5 over its ordered text rows. */
async function snapshotTables(): Promise<Map<string, string>> {
  const snapshot = new Map<string, string>();
  for (const table of await publicTableNames()) {
    const [entry] = await query<{ rowCount: string; digest: string }>(
      `SELECT count(*)::text AS "rowCount",
              coalesce(md5(string_agg(row_text, E'\\n' ORDER BY row_text)), 'empty') AS digest
         FROM (SELECT t::text AS row_text FROM public."${table}" AS t) AS snap`
    );
    snapshot.set(table, `${entry?.rowCount ?? "?"}:${entry?.digest ?? "?"}`);
  }
  return snapshot;
}
async function tablesContaining(needle: string): Promise<string[]> {
  const hits: string[] = [];
  for (const table of await publicTableNames()) {
    const [row] = await query<{ hit: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM public."${table}" AS t WHERE position($1 in t::text) > 0) AS hit`,
      [needle]
    );
    if (row?.hit) hits.push(table);
  }
  return hits;
}
/** Walks the Drizzle error `cause` chain to find the PostgreSQL SQLSTATE. */
function hasPgCode(error: unknown, code: string): boolean {
  for (let e = error, depth = 0; depth < 5 && typeof e === "object" && e !== null; depth += 1) {
    if ((e as { code?: unknown }).code === code) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
function sortedByVariant<T extends { variantId: string }>(items: readonly T[]): T[] {
  return [...items].sort((left, right) => left.variantId.localeCompare(right.variantId));
}
function pgTest(name: string, body: () => Promise<void>): void {
  it(name, body, TEST_TIMEOUT_MS);
}

describe("P1-6 PostgreSQL 16 cart repository evidence", () => {
  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL required: PostgreSQL 16 only (no skip, no mock).");
    pool = getPool(url).pool;
    const [current] = await query<{ num: string; text: string }>(
      `SELECT current_setting('server_version_num') AS num, current_setting('server_version') AS text`
    );
    expect(Math.trunc(Number(current?.num ?? "0") / 10000)).toBe(16);
    expect(current?.text.startsWith("16.")).toBe(true);
    registerDbCartRepository();
    const catalog = new DbCatalogRepository();
    setCatalogRepository(catalog);
    const [a, b] = await Promise.all(
      [VARIANT_A, VARIANT_B].map((id) => catalog.findVariantById(id))
    );
    if (!a || !b) throw new Error("Seeded catalog variants missing: run `pnpm db:verify` first.");
    expect([a.variant.priceMinor, b.variant.priceMinor]).toEqual([PRICE_A_MINOR, PRICE_B_MINOR]);
    for (const v of [a, b]) expect(v.variant.stockAvailable).toBeGreaterThanOrEqual(16);
  }, TEST_TIMEOUT_MS);

  beforeEach(() => pool.query("DELETE FROM cart_items; DELETE FROM carts"));
  afterAll(() => closePool());

  pgTest("stores SHA-256(raw token) in carts.token_hash, never the raw token", async () => {
    const token = mintToken();
    const created = await new DbCartRepository().getOrCreate(token.hash);
    await createCartService().addItem(token.hash, { variantId: VARIANT_A, quantity: 2 });
    const stored = await query<{ tokenHash: string }>(
      `SELECT token_hash AS "tokenHash" FROM carts WHERE id = $1`,
      [created.id]
    );
    expect(stored).toHaveLength(1);
    const tokenHash = stored[0]?.tokenHash ?? "";
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect([tokenHash, tokenHash === sha256(token.raw)]).toEqual([token.hash, true]);
    expect(tokenHash).not.toBe(token.raw);
    const rawHits = await query<{ id: string }>(
      `SELECT id FROM carts WHERE token_hash = $1 OR token_hash LIKE '%' || $1 || '%'`,
      [token.raw]
    );
    expect(rawHits).toEqual([]);
    expect(await tablesContaining(token.raw)).toEqual([]);
    expect(await tablesContaining(token.hash)).toEqual(["carts"]);
  });

  pgTest("concurrent first use of one token creates exactly one cart row", async () => {
    const token = mintToken();
    const repo = new DbCartRepository();
    const carts = await Promise.all(Array.from({ length: 16 }, () => repo.getOrCreate(token.hash)));
    expect(new Set(carts.map((cart) => cart.id)).size).toBe(1);
    for (const cart of carts) expect(cart.items).toEqual([]);
    const rows = await cartRowsFor(token.hash);
    expect([rows.length, rows[0]?.id]).toEqual([1, carts[0]?.id]);
    const itemRows = await query<{ n: string }>("SELECT count(*)::text AS n FROM cart_items");
    expect(itemRows[0]?.n).toBe("0");
  });

  pgTest("concurrent addItem increments on one cart lose no updates", async () => {
    const token = mintToken();
    const service = createCartService();
    const addOne = (variantId: string) => service.addItem(token.hash, { variantId, quantity: 1 });
    await Promise.all([
      ...Array.from({ length: 10 }, () => addOne(VARIANT_A)),
      ...Array.from({ length: 6 }, () => addOne(VARIANT_B))
    ]);
    const want = [
      { variantId: VARIANT_A, quantity: 10 },
      { variantId: VARIANT_B, quantity: 6 }
    ];
    expect(await itemsFor(token.hash)).toEqual(want);
    expect(await cartRowsFor(token.hash)).toHaveLength(1);
    const reread = await new DbCartRepository().getOrCreate(token.hash);
    expect(sortedByVariant(reread.items)).toEqual(want);
    const rebuilt = await createCartService().getCart(token.hash);
    expect(rebuilt.quote.subtotal.amountMinor).toBe(10 * PRICE_A_MINOR + 6 * PRICE_B_MINOR);
    expect(rebuilt.quote.grandTotal.amountMinor).toBe(10 * PRICE_A_MINOR + 6 * PRICE_B_MINOR);
  });

  pgTest("reads the cart back through fresh repository and service instances", async () => {
    const token = mintToken();
    const svc = createCartService();
    const first = await svc.addItem(token.hash, { variantId: VARIANT_A, quantity: 3 });
    const cartId = first.id;
    const persisted = await cartState(token.hash);
    expect(persisted.carts).toHaveLength(1);
    expect(persisted.items).toHaveLength(1);
    const fromRepository = await new DbCartRepository().getOrCreate(token.hash);
    expect(fromRepository.id).toBe(cartId);
    expect(fromRepository.items).toEqual([{ variantId: VARIANT_A, quantity: 3 }]);
    const fromFreshService = await createCartService().getCart(token.hash);
    expect(fromFreshService.id).toBe(cartId);
    expect(fromFreshService.items).toHaveLength(1);
    expect(fromFreshService.items[0]?.variantId).toBe(VARIANT_A);
    expect(fromFreshService.items[0]?.quantity).toBe(3);
    expect(fromFreshService.quote.subtotal.amountMinor).toBe(3 * PRICE_A_MINOR);
  });

  pgTest("updates quantity, removes an item, clears items and deletes the cart row", async () => {
    const token = mintToken();
    const service = createCartService();
    await service.addItem(token.hash, { variantId: VARIANT_A, quantity: 2 });
    await service.addItem(token.hash, { variantId: VARIANT_B, quantity: 1 });
    const updated = await service.updateItem(token.hash, VARIANT_A, { quantity: 5 });
    const lineA = updated.items.find((item) => item.variantId === VARIANT_A);
    expect(lineA?.quantity).toBe(5);
    expect(lineA?.lineSubtotal.amountMinor).toBe(5 * PRICE_A_MINOR);
    expect(updated.quote.subtotal.amountMinor).toBe(5 * PRICE_A_MINOR + PRICE_B_MINOR);
    expect(await itemsFor(token.hash)).toEqual([
      { variantId: VARIANT_A, quantity: 5 },
      { variantId: VARIANT_B, quantity: 1 }
    ]);
    const removed = await service.removeItem(token.hash, VARIANT_B);
    expect(removed.items.map((item) => item.variantId)).toEqual([VARIANT_A]);
    expect(await itemsFor(token.hash)).toEqual([{ variantId: VARIANT_A, quantity: 5 }]);
    const afterRemove = await new DbCartRepository().getOrCreate(token.hash);
    expect(afterRemove.items).toEqual([{ variantId: VARIANT_A, quantity: 5 }]);
    expect((await service.removeItem(token.hash, VARIANT_A)).items).toEqual([]);
    expect([await itemsFor(token.hash), (await cartRowsFor(token.hash)).length]).toEqual([[], 1]);
    await service.addItem(token.hash, { variantId: VARIANT_B, quantity: 4 });
    expect((await service.clear(token.hash)).items).toEqual([]);
    expect([await itemsFor(token.hash), (await cartRowsFor(token.hash)).length]).toEqual([[], 1]);
    await service.addItem(token.hash, { variantId: VARIANT_B, quantity: 1 });
    await new DbCartRepository().clear(token.hash);
    expect(await cartRowsFor(token.hash)).toEqual([]);
    expect(await itemsFor(token.hash)).toEqual([]);
  });

  pgTest("forced failure after writes rolls back carts and cart_items completely", async () => {
    const token = mintToken();
    const repo = new DbCartRepository();
    await createCartService().addItem(token.hash, { variantId: VARIANT_A, quantity: 2 });
    await createCartService().addItem(token.hash, { variantId: VARIANT_B, quantity: 1 });
    const before = await cartState(token.hash);
    const current = await repo.getOrCreate(token.hash);
    expect(before.items).toHaveLength(2);
    const transactionFailure = await repo
      .withCartTransaction(token.hash, async (stored) => ({
        next: {
          ...stored,
          items: [
            { variantId: VARIANT_A, quantity: 1 },
            { variantId: GHOST_VARIANT, quantity: 3 }
          ],
          updatedAt: new Date(Date.now() + 60_000).toISOString()
        },
        result: null
      }))
      .catch((error: unknown) => error);
    expect(transactionFailure).toBeInstanceOf(Error);
    expect(hasPgCode(transactionFailure, "23503")).toBe(true);
    expect(await cartState(token.hash)).toEqual(before);
    const saveFailure = await repo
      .save(token.hash, {
        ...current,
        items: [
          { variantId: VARIANT_A, quantity: 4 },
          { variantId: VARIANT_B, quantity: 4 },
          { variantId: GHOST_VARIANT, quantity: 1 }
        ],
        updatedAt: new Date(Date.now() + 120_000).toISOString()
      })
      .catch((error: unknown) => error);
    expect(saveFailure).toBeInstanceOf(Error);
    expect(hasPgCode(saveFailure, "23503")).toBe(true);
    expect(await cartState(token.hash)).toEqual(before);
    const reread = await new DbCartRepository().getOrCreate(token.hash);
    expect(reread.id).toBe(current.id);
    expect(reread.updatedAt).toBe(current.updatedAt);
    expect(sortedByVariant(reread.items)).toEqual([
      { variantId: VARIANT_A, quantity: 2 },
      { variantId: VARIANT_B, quantity: 1 }
    ]);
    const rebuilt = await createCartService().getCart(token.hash);
    expect(rebuilt.quote.subtotal.amountMinor).toBe(2 * PRICE_A_MINOR + PRICE_B_MINOR);
  });

  pgTest("changes only carts and cart_items across the full repository operation set", async () => {
    const before = await snapshotTables();
    expect(before.size).toBeGreaterThanOrEqual(10);
    for (const table of CORE) expect(before.has(table)).toBe(true);
    const service = createCartService();
    const repo = new DbCartRepository();
    const tokenA = mintToken();
    const tokenB = mintToken();
    await Promise.all(Array.from({ length: 4 }, () => repo.getOrCreate(tokenA.hash)));
    await Promise.all([
      service.addItem(tokenA.hash, { variantId: VARIANT_A, quantity: 1 }),
      service.addItem(tokenA.hash, { variantId: VARIANT_A, quantity: 1 }),
      service.addItem(tokenA.hash, { variantId: VARIANT_A, quantity: 1 }),
      service.addItem(tokenA.hash, { variantId: VARIANT_B, quantity: 2 }),
      service.addItem(tokenB.hash, { variantId: VARIANT_B, quantity: 1 })
    ]);
    await service.updateItem(tokenA.hash, VARIANT_A, { quantity: 4 });
    await service.removeItem(tokenA.hash, VARIANT_B);
    const ghostAttempt = await repo
      .withCartTransaction(tokenA.hash, async (stored) => ({
        next: { ...stored, items: [{ variantId: GHOST_VARIANT, quantity: 1 }] },
        result: null
      }))
      .catch((error: unknown) => error);
    expect(hasPgCode(ghostAttempt, "23503")).toBe(true);
    const after = await snapshotTables();
    expect([...after.keys()]).toEqual([...before.keys()]);
    const changed = [...new Set([...before.keys(), ...after.keys()])]
      .sort()
      .filter((name) => before.get(name) !== after.get(name));
    expect(changed).toEqual(["cart_items", "carts"]);
    for (const table of UNTOUCHED) expect(after.get(table)).toBe(before.get(table));
    expect(await itemsFor(tokenA.hash)).toEqual([{ variantId: VARIANT_A, quantity: 4 }]);
  });
});
