import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CART_TTL_MS,
  CartService,
  InMemoryCatalogRepository,
  getCartRepository,
  resetDomainRepositories,
  type CatalogProductRecord,
  type StoredCart
} from "@lumora/core/server";
import {
  DbCartRepository,
  registerDbCartRepository,
  type CartDataSource,
  type CartItemRow,
  type CartRow,
  type CartTx
} from "./cart-repository.js";

const T0 = "2026-12-01T00:00:00.000Z";
const RAW_TOKEN = "raw-cookie-token-that-must-never-be-persisted-0123456789";
const HASH_A = createHash("sha256").update(RAW_TOKEN).digest("hex");
const HASH_B = createHash("sha256").update("another-raw-cookie-token-0123456789").digest("hex");
const VARIANT_A = "30000000-0000-4000-8000-000000000001";
const VARIANT_B = "30000000-0000-4000-8000-000000000002";
const PRODUCT_ID = "20000000-0000-4000-8000-000000000001";
const CATEGORY_ID = "10000000-0000-4000-8000-000000000001";

interface FakeState {
  carts: Map<string, CartRow>;
  items: Map<string, CartItemRow[]>;
}

/**
 * In-memory transaction simulator modelling PostgreSQL READ COMMITTED row locks
 * on carts.token_hash. A transaction acquires the per-hash lock before reading
 * current state and releases it only on commit/rollback; staged writes become
 * visible atomically on commit.
 */
class FakeCartDataSource implements CartDataSource {
  readonly state: FakeState = { carts: new Map(), items: new Map() };
  readonly operations: string[] = [];
  failNextUpdate = false;
  private now = new Date(T0);
  private sequence = 0;
  private readonly locks = new Map<string, Promise<void>>();

  setNow(date: Date): void {
    this.now = date;
  }

  nextCartId(): string {
    this.sequence += 1;
    return `cart-${String(this.sequence).padStart(8, "0")}`;
  }

  async withTransaction<T>(work: (tx: CartTx) => Promise<T>): Promise<T> {
    const tx = new FakeCartTx(this);
    try {
      const result = await work(tx);
      tx.commit();
      return result;
    } catch (error) {
      tx.rollback();
      throw error;
    }
  }

  async acquireRowLock(tokenHash: string): Promise<() => void> {
    const previous = this.locks.get(tokenHash) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(tokenHash, current);
    await previous;
    return () => {
      release();
      if (this.locks.get(tokenHash) === current) this.locks.delete(tokenHash);
    };
  }
}

class FakeCartTx implements CartTx {
  private readonly stagedCarts = new Map<string, CartRow>();
  private readonly stagedItems = new Map<string, CartItemRow[]>();
  private readonly deletedCartIds = new Set<string>();
  private releaseLock?: () => void;
  private lockedHash?: string;

  constructor(private readonly source: FakeCartDataSource) {}

  private cloneRow(row: CartRow): CartRow {
    return {
      ...row,
      expiresAt: new Date(row.expiresAt),
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt)
    };
  }

  private readCartByHash(tokenHash: string): CartRow | undefined {
    const staged = this.stagedCarts.get(tokenHash);
    if (staged) return this.cloneRow(staged);
    const committed = this.source.state.carts.get(tokenHash);
    return committed ? this.cloneRow(committed) : undefined;
  }

  private readCartById(cartId: string): CartRow | undefined {
    for (const row of this.stagedCarts.values()) {
      if (row.id === cartId) return this.cloneRow(row);
    }
    for (const row of this.source.state.carts.values()) {
      if (row.id === cartId) return this.cloneRow(row);
    }
    return undefined;
  }

  private assertLocked(tokenHash: string): void {
    if (this.lockedHash !== tokenHash) {
      throw new Error("Cart row lock must be acquired before reading or writing cart state.");
    }
  }

  async lockCart(tokenHash: string): Promise<CartRow | null> {
    this.source.operations.push("lockCart:SELECT carts FOR UPDATE");
    if (this.lockedHash !== tokenHash) {
      this.releaseLock = await this.source.acquireRowLock(tokenHash);
      this.lockedHash = tokenHash;
    }
    return this.readCartByHash(tokenHash) ?? null;
  }

  async insertCartIfAbsent(tokenHash: string, now: Date, expiresAt: Date): Promise<CartRow | null> {
    this.source.operations.push("insertCartIfAbsent:INSERT carts ON CONFLICT DO NOTHING");
    // An INSERT ... ON CONFLICT waits for any concurrent inserting transaction
    // before deciding whether the unique token_hash row is available.
    if (this.lockedHash !== tokenHash) {
      this.releaseLock = await this.source.acquireRowLock(tokenHash);
      this.lockedHash = tokenHash;
    }
    if (this.source.state.carts.has(tokenHash)) return null;
    const row: CartRow = {
      id: this.source.nextCartId(),
      tokenHash,
      couponCode: null,
      expiresAt: new Date(expiresAt),
      createdAt: new Date(now),
      updatedAt: new Date(now)
    };
    this.stagedCarts.set(tokenHash, row);
    return this.cloneRow(row);
  }

  async listItems(cartId: string): Promise<CartItemRow[]> {
    this.source.operations.push("listItems:SELECT cart_items");
    const staged = this.stagedItems.get(cartId);
    const rows = staged ?? this.source.state.items.get(cartId) ?? [];
    return rows.map((row) => ({ ...row })).sort((a, b) => a.variantId.localeCompare(b.variantId));
  }

  async deleteItems(cartId: string): Promise<void> {
    this.source.operations.push("deleteItems:DELETE cart_items");
    this.stagedItems.set(cartId, []);
  }

  async insertItems(
    cartId: string,
    items: { variantId: string; quantity: number }[],
    now: Date
  ): Promise<void> {
    void now;
    this.source.operations.push("insertItems:INSERT cart_items");
    const current = this.stagedItems.get(cartId) ?? this.source.state.items.get(cartId) ?? [];
    this.stagedItems.set(cartId, [
      ...current.map((row) => ({ ...row })),
      ...items.map((item) => ({ cartId, variantId: item.variantId, quantity: item.quantity }))
    ]);
  }

  async updateCart(cartId: string, values: { expiresAt: Date; updatedAt: Date }): Promise<CartRow> {
    this.source.operations.push("updateCart:UPDATE carts");
    if (this.source.failNextUpdate) {
      this.source.failNextUpdate = false;
      throw new Error("Simulated constraint failure after cart_items delete.");
    }
    const row = this.readCartById(cartId);
    if (!row) throw new Error("Cart row disappeared while locked.");
    this.assertLocked(row.tokenHash);
    const updated: CartRow = {
      ...row,
      expiresAt: new Date(values.expiresAt),
      updatedAt: new Date(values.updatedAt)
    };
    this.stagedCarts.set(row.tokenHash, updated);
    return this.cloneRow(updated);
  }

  async deleteCart(cartId: string): Promise<void> {
    this.source.operations.push("deleteCart:DELETE carts");
    const row = this.readCartById(cartId);
    if (!row) return;
    this.assertLocked(row.tokenHash);
    this.stagedCarts.delete(row.tokenHash);
    this.deletedCartIds.add(cartId);
  }

  commit(): void {
    for (const cartId of this.deletedCartIds) {
      for (const [tokenHash, row] of this.source.state.carts) {
        if (row.id === cartId) this.source.state.carts.delete(tokenHash);
      }
    }
    for (const [tokenHash, row] of this.stagedCarts) {
      this.source.state.carts.set(tokenHash, this.cloneRow(row));
    }
    for (const [cartId, rows] of this.stagedItems) {
      if (rows.length === 0) {
        this.source.state.items.delete(cartId);
      } else {
        this.source.state.items.set(
          cartId,
          rows.map((row) => ({ ...row }))
        );
      }
    }
    this.releaseLock?.();
  }

  rollback(): void {
    this.releaseLock?.();
  }
}

function catalog(): CatalogProductRecord[] {
  return [
    {
      id: PRODUCT_ID,
      slug: "test-candle",
      title: "Test Candle",
      description: "Synthetic catalog item",
      categoryId: CATEGORY_ID,
      categorySlug: "scents",
      status: "active",
      seoTitle: null,
      seoDescription: null,
      createdAt: T0,
      updatedAt: T0,
      images: [],
      variants: [
        {
          id: VARIANT_A,
          productId: PRODUCT_ID,
          sku: "LUM-CART-A",
          title: "Variant A",
          options: {},
          priceMinor: 1000,
          currency: "USD",
          stockAvailable: 100,
          active: true,
          createdAt: T0,
          updatedAt: T0
        },
        {
          id: VARIANT_B,
          productId: PRODUCT_ID,
          sku: "LUM-CART-B",
          title: "Variant B",
          options: {},
          priceMinor: 2500,
          currency: "USD",
          stockAvailable: 100,
          active: true,
          createdAt: T0,
          updatedAt: T0
        }
      ]
    }
  ];
}

afterEach(() => {
  resetDomainRepositories();
  vi.restoreAllMocks();
});

describe("DbCartRepository", () => {
  it("rereads the same cart by token hash across repository instances and stores only the hash", async () => {
    const source = new FakeCartDataSource();
    const repo = new DbCartRepository(source);
    const otherRepo = new DbCartRepository(source);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const created = await repo.getOrCreate(HASH_A);
    const items: StoredCart["items"] = [
      { variantId: VARIANT_A, quantity: 2 },
      { variantId: VARIANT_B, quantity: 1 }
    ];
    await repo.save(HASH_A, { ...created, items });

    const expected: StoredCart = { ...created, items };
    expect(await repo.getOrCreate(HASH_A)).toEqual(expected);
    expect(await otherRepo.getOrCreate(HASH_A)).toEqual(expected);
    expect([...source.state.carts.keys()]).toEqual([HASH_A]);
    expect(JSON.stringify(source.state)).not.toContain(RAW_TOKEN);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("resets an expired cart in the same locked transaction and refreshes TTL", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(T0));
      const source = new FakeCartDataSource();
      const repo = new DbCartRepository(source);
      const created = await repo.getOrCreate(HASH_A);
      await repo.save(HASH_A, { ...created, items: [{ variantId: VARIANT_A, quantity: 3 }] });

      const expiredAt = new Date(Date.parse(T0) + CART_TTL_MS + 1);
      source.setNow(expiredAt);
      vi.setSystemTime(expiredAt);
      source.operations.length = 0;
      const reset = await repo.getOrCreate(HASH_A);

      expect(reset.id).toBe(created.id);
      expect(reset.items).toEqual([]);
      expect(Date.parse(reset.expiresAt)).toBeGreaterThan(Date.parse(T0) + CART_TTL_MS);
      expect(source.operations[0]).toBe("lockCart:SELECT carts FOR UPDATE");
      expect(source.operations.indexOf("deleteItems:DELETE cart_items")).toBeLessThan(
        source.operations.indexOf("updateCart:UPDATE carts")
      );
      expect(await repo.getOrCreate(HASH_A)).toEqual(reset);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears cart_items before carts with no orphans and re-creates an empty cart", async () => {
    const source = new FakeCartDataSource();
    const repo = new DbCartRepository(source);
    const created = await repo.getOrCreate(HASH_A);
    await repo.save(HASH_A, { ...created, items: [{ variantId: VARIANT_A, quantity: 1 }] });

    source.operations.length = 0;
    await repo.clear(HASH_A);

    expect(source.state.carts.size).toBe(0);
    expect(source.state.items.size).toBe(0);
    expect(source.operations[0]).toBe("lockCart:SELECT carts FOR UPDATE");
    expect(source.operations.indexOf("deleteItems:DELETE cart_items")).toBeLessThan(
      source.operations.indexOf("deleteCart:DELETE carts")
    );
    expect((await repo.getOrCreate(HASH_A)).items).toEqual([]);
    expect(JSON.stringify(source.operations)).not.toMatch(
      /orders|inventory|coupons|payments|email/
    );
  });

  it("rolls back partially staged writes without leaving any cart or item changes", async () => {
    const source = new FakeCartDataSource();
    const repo = new DbCartRepository(source);
    const created = await repo.getOrCreate(HASH_A);
    const before: StoredCart = { ...created, items: [{ variantId: VARIANT_A, quantity: 2 }] };
    await repo.save(HASH_A, before);

    source.failNextUpdate = true;
    await expect(
      repo.save(HASH_A, { ...before, items: [{ variantId: VARIANT_B, quantity: 5 }] })
    ).rejects.toThrow("Simulated constraint failure");
    expect(await repo.getOrCreate(HASH_A)).toEqual(before);
    expect(source.state.items.size).toBe(1);

    await expect(
      repo.withCartTransaction(HASH_A, async () => {
        throw new Error("Domain validation rejected inside lock");
      })
    ).rejects.toThrow("Domain validation rejected inside lock");
    expect(await repo.getOrCreate(HASH_A)).toEqual(before);
  });

  it("serializes concurrent first-time creation into a single cart row", async () => {
    const source = new FakeCartDataSource();
    const repo = new DbCartRepository(source);

    const results = await Promise.all(Array.from({ length: 12 }, () => repo.getOrCreate(HASH_B)));

    expect(new Set(results.map((cart) => cart.id)).size).toBe(1);
    expect(source.state.carts.size).toBe(1);
    expect([...source.state.carts.keys()]).toEqual([HASH_B]);
  });

  it("registers idempotently without replacing an existing DbCartRepository", () => {
    resetDomainRepositories();
    expect(getCartRepository()).not.toBeInstanceOf(DbCartRepository);

    registerDbCartRepository();
    const registered = getCartRepository();
    expect(registered).toBeInstanceOf(DbCartRepository);

    registerDbCartRepository();
    expect(getCartRepository()).toBe(registered);
  });
});

describe("DbCartRepository concurrent CartService transactions", () => {
  it("sums concurrent addItem increments on the same cart and keeps every variant", async () => {
    const source = new FakeCartDataSource();
    const repo = new DbCartRepository(source);
    const service = new CartService(new InMemoryCatalogRepository(catalog()), repo);

    const incrementsA = Array.from({ length: 10 }, () =>
      service.addItem(HASH_A, { variantId: VARIANT_A, quantity: 1 })
    );
    const incrementsB = Array.from({ length: 6 }, () =>
      service.addItem(HASH_A, { variantId: VARIANT_B, quantity: 1 })
    );
    await Promise.all([...incrementsA, ...incrementsB]);

    const cart = await service.getCart(HASH_A);
    expect(
      cart.items.map((item) => ({ variantId: item.variantId, quantity: item.quantity }))
    ).toEqual([
      { variantId: VARIANT_A, quantity: 10 },
      { variantId: VARIANT_B, quantity: 6 }
    ]);
    expect(cart.quote.subtotal.amountMinor).toBe(10 * 1000 + 6 * 2500);
    expect(await new DbCartRepository(source).getOrCreate(HASH_A)).toMatchObject({
      items: [
        { variantId: VARIANT_A, quantity: 10 },
        { variantId: VARIANT_B, quantity: 6 }
      ]
    });
  });

  it("rejects over-stock concurrent increments without partial writes", async () => {
    const source = new FakeCartDataSource();
    const repo = new DbCartRepository(source);
    const service = new CartService(new InMemoryCatalogRepository(catalog()), repo);

    // VARIANT_A has stockAvailable=100; 99 + 2 exceeds the 99 max quantity.
    await service.addItem(HASH_A, { variantId: VARIANT_A, quantity: 99 });
    await expect(
      service.addItem(HASH_A, { variantId: VARIANT_A, quantity: 2 })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    expect(await repo.getOrCreate(HASH_A)).toMatchObject({
      items: [{ variantId: VARIANT_A, quantity: 99 }]
    });
  });
});
