import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import {
  CART_TTL_MS,
  getCartRepository,
  setCartRepository,
  type CartRepository,
  type CartTransactionResult,
  type StoredCart
} from "@lumora/core/server";
import { withTransaction, type DbTransaction, type TransactionOptions } from "./client.js";
import { cartItems, carts } from "./schema.js";

export interface CartRow {
  id: string;
  tokenHash: string;
  couponCode: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CartItemRow {
  cartId: string;
  variantId: string;
  quantity: number;
}

/**
 * Transaction-scoped cart primitives. The default implementation runs against
 * carts/cart_items only, never touching orders, inventory, coupons, payments or
 * email tables.
 */
export interface CartTx {
  /** SELECT ... FROM carts WHERE token_hash = $1 FOR UPDATE */
  lockCart(tokenHash: string): Promise<CartRow | null>;
  /** INSERT ... ON CONFLICT (token_hash) DO NOTHING RETURNING * */
  insertCartIfAbsent(tokenHash: string, now: Date, expiresAt: Date): Promise<CartRow | null>;
  listItems(cartId: string): Promise<CartItemRow[]>;
  deleteItems(cartId: string): Promise<void>;
  insertItems(
    cartId: string,
    items: { variantId: string; quantity: number }[],
    now: Date
  ): Promise<void>;
  updateCart(cartId: string, values: { expiresAt: Date; updatedAt: Date }): Promise<CartRow>;
  deleteCart(cartId: string): Promise<void>;
}

export interface CartDataSource {
  withTransaction<T>(work: (tx: CartTx) => Promise<T>, options?: TransactionOptions): Promise<T>;
}

function createDrizzleCartTx(tx: DbTransaction): CartTx {
  return {
    async lockCart(tokenHash) {
      const rows = await tx
        .select()
        .from(carts)
        .where(eq(carts.tokenHash, tokenHash))
        .for("update")
        .limit(1);
      return rows[0] ?? null;
    },
    async insertCartIfAbsent(tokenHash, now, expiresAt) {
      const rows = await tx
        .insert(carts)
        .values({
          id: randomUUID(),
          tokenHash,
          couponCode: null,
          expiresAt,
          createdAt: now,
          updatedAt: now
        })
        .onConflictDoNothing({ target: carts.tokenHash })
        .returning();
      return rows[0] ?? null;
    },
    async listItems(cartId) {
      return tx
        .select({
          cartId: cartItems.cartId,
          variantId: cartItems.variantId,
          quantity: cartItems.quantity
        })
        .from(cartItems)
        .where(eq(cartItems.cartId, cartId))
        .orderBy(asc(cartItems.createdAt), asc(cartItems.variantId));
    },
    async deleteItems(cartId) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cartId));
    },
    async insertItems(cartId, items, now) {
      if (items.length === 0) return;
      await tx.insert(cartItems).values(
        items.map((item) => ({
          cartId,
          variantId: item.variantId,
          quantity: item.quantity,
          createdAt: now,
          updatedAt: now
        }))
      );
    },
    async updateCart(cartId, values) {
      const [row] = await tx.update(carts).set(values).where(eq(carts.id, cartId)).returning();
      if (!row) throw new Error("Cart row disappeared while locked.");
      return row;
    },
    async deleteCart(cartId) {
      await tx.delete(carts).where(eq(carts.id, cartId));
    }
  };
}

const defaultCartDataSource: CartDataSource = {
  withTransaction(work, options) {
    // READ COMMITTED lets the concurrent-insert fallback observe the winner's row.
    return withTransaction((tx) => work(createDrizzleCartTx(tx)), {
      isolationLevel: "read committed",
      ...options
    });
  }
};

function assertTokenHash(cartTokenHash: string): void {
  if (typeof cartTokenHash !== "string" || cartTokenHash.length < 1 || cartTokenHash.length > 128) {
    // Never log or interpolate the token hash.
    throw new Error("Invalid cart token hash length.");
  }
}

function assertValidItems(items: StoredCart["items"]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw new Error("Cart item quantity must be an integer between 1 and 99.");
    }
    if (seen.has(item.variantId)) {
      throw new Error("Duplicate variant in cart items.");
    }
    seen.add(item.variantId);
  }
}

function toStoredCart(row: CartRow, items: CartItemRow[]): StoredCart {
  return {
    id: row.id,
    items: items.map(({ variantId, quantity }) => ({ variantId, quantity })),
    expiresAt: row.expiresAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

async function writeCartState(
  tx: CartTx,
  cartId: string,
  cart: StoredCart,
  now: Date
): Promise<void> {
  assertValidItems(cart.items);
  const expiresAt = new Date(cart.expiresAt);
  const updatedAt = new Date(cart.updatedAt);
  if (Number.isNaN(expiresAt.getTime()) || Number.isNaN(updatedAt.getTime())) {
    throw new Error("Cart timestamps must be valid ISO dates.");
  }
  // Always remove cart_items before updating carts so no half-cleaned state is visible.
  await tx.deleteItems(cartId);
  await tx.insertItems(cartId, cart.items, now);
  await tx.updateCart(cartId, { expiresAt, updatedAt });
}

/**
 * Production CartRepository backed by carts/cart_items. A single WITH TRANSACTION
 * holds SELECT ... FOR UPDATE on the token_hash row from reading current state
 * through commit, including first-time concurrent upsert and expiry reset.
 */
export class DbCartRepository implements CartRepository {
  constructor(private readonly dataSource: CartDataSource = defaultCartDataSource) {}

  async getOrCreate(cartTokenHash: string): Promise<StoredCart> {
    return this.withLockedCart(cartTokenHash, async (_tx, current) => current);
  }

  async save(cartTokenHash: string, cart: StoredCart): Promise<void> {
    await this.withLockedCart(cartTokenHash, async (tx, current) => {
      await writeCartState(tx, current.id, cart, new Date());
    });
  }

  async clear(cartTokenHash: string): Promise<void> {
    await this.withLockedCart(cartTokenHash, async (tx, current) => {
      await tx.deleteItems(current.id);
      await tx.deleteCart(current.id);
    });
  }

  async withCartTransaction<T>(
    cartTokenHash: string,
    work: (current: StoredCart) => Promise<CartTransactionResult<T>>
  ): Promise<T> {
    return this.withLockedCart(cartTokenHash, async (tx, current) => {
      const { next, result } = await work(current);
      await writeCartState(tx, current.id, next, new Date());
      return result;
    });
  }

  private async withLockedCart<T>(
    cartTokenHash: string,
    work: (tx: CartTx, current: StoredCart) => Promise<T>
  ): Promise<T> {
    assertTokenHash(cartTokenHash);
    return this.dataSource.withTransaction(
      async (tx) => {
        const now = new Date();
        let row = await tx.lockCart(cartTokenHash);
        if (!row) {
          const expiresAt = new Date(now.getTime() + CART_TTL_MS);
          row = await tx.insertCartIfAbsent(cartTokenHash, now, expiresAt);
          if (!row) {
            // Another transaction claimed the unique token_hash first; wait for
            // its commit, then lock the committed row before reading any state.
            row = await tx.lockCart(cartTokenHash);
          }
          if (!row) throw new Error("Unable to acquire cart row lock.");
        }

        let current: StoredCart;
        if (row.expiresAt.getTime() <= now.getTime()) {
          await tx.deleteItems(row.id);
          const refreshed = await tx.updateCart(row.id, {
            expiresAt: new Date(now.getTime() + CART_TTL_MS),
            updatedAt: now
          });
          current = toStoredCart(refreshed, []);
        } else {
          current = toStoredCart(row, await tx.listItems(row.id));
        }
        return work(tx, current);
      },
      { isolationLevel: "read committed" }
    );
  }
}

/** Register the DB-backed cart adapter as the core composition root (idempotent). */
export function registerDbCartRepository(): void {
  if (getCartRepository() instanceof DbCartRepository) return;
  setCartRepository(new DbCartRepository());
}
