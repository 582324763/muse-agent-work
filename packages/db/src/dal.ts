import { and, asc, eq, sql } from "drizzle-orm";
import { getPool, withTransaction, type DbTransaction } from "./client.js";
import {
  categories,
  emailOutbox,
  inventoryItems,
  orderItems,
  orders,
  productImages,
  productVariants,
  products,
  webhookEvents,
  type PaymentProvider
} from "./schema.js";

/**
 * T103 DAL — read primitives, invariant guards and transaction/row-lock helpers.
 *
 * Boundaries:
 * - All connection strings go through db-env.mjs via getPool()/withTransaction().
 * - USD-only settlement money; FX rates are display-only (C-08).
 * - Manual tax authority remains in @lumora/core/server; this DAL never computes tax.
 * - Order numbers follow LM-YYYYMMDD-NNNN (also enforced by DB CHECK).
 * - C-06: refunds are manual Stripe Dashboard actions; this DAL provides NO refund
 *   initiation / funds movement call and NO automatic inventory replenishment.
 * - PLAN.md v1.2: checkout/payment/refund write links stay dormant; orders,
 *   payments, refunds and reconciliation tables are preserved for transaction v2.
 */

export const ORDER_NUMBER_PATTERN = /^LM-[0-9]{8}-[0-9]{4}$/;

export function assertUsdSettlement(currency: string): "USD" {
  if (currency !== "USD") {
    throw new Error(`Non-USD settlement currency is forbidden: ${currency}`);
  }
  return "USD";
}

export function assertOrderNumber(orderNumber: string): string {
  if (!ORDER_NUMBER_PATTERN.test(orderNumber)) {
    throw new Error(`Order number must match LM-YYYYMMDD-NNNN: ${orderNumber}`);
  }
  return orderNumber;
}

export interface CatalogVariant {
  id: string;
  productId: string;
  sku: string;
  title: string;
  options: Record<string, string>;
  priceMinor: number;
  currency: "USD";
  active: boolean;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogProduct {
  id: string;
  slug: string;
  title: string;
  description: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  status: "draft" | "active" | "archived";
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: string;
  updatedAt: string;
  images: {
    id: string;
    productId: string;
    r2Key: string;
    url: string;
    alt: string;
    sortOrder: number;
  }[];
  variants: CatalogVariant[];
}

export interface CatalogCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

type CatalogProductRow = {
  product: typeof products.$inferSelect;
  category: typeof categories.$inferSelect;
};

async function loadCatalogDetails(productRows: CatalogProductRow[]): Promise<CatalogProduct[]> {
  if (productRows.length === 0) return [];

  const { db } = getPool();
  const productIds = productRows.map((row) => row.product.id);
  const [variantRows, imageRows] = await Promise.all([
    db
      .select({ variant: productVariants, inventory: inventoryItems })
      .from(productVariants)
      .leftJoin(inventoryItems, eq(inventoryItems.variantId, productVariants.id))
      .where(
        sql`${productVariants.productId} IN (${sql.join(
          productIds.map((id) => sql`${id}`),
          sql`, `
        )})`
      )
      .orderBy(asc(productVariants.sku)),
    db
      .select({ image: productImages })
      .from(productImages)
      .where(
        sql`${productImages.productId} IN (${sql.join(
          productIds.map((id) => sql`${id}`),
          sql`, `
        )})`
      )
      .orderBy(asc(productImages.sortOrder))
  ]);

  const variantsByProduct = new Map<string, CatalogVariant[]>();
  for (const { variant, inventory } of variantRows) {
    const currency = assertUsdSettlement(variant.currency);
    const onHand = inventory?.onHand ?? 0;
    const reserved = inventory?.reserved ?? 0;
    const entry: CatalogVariant = {
      id: variant.id,
      productId: variant.productId,
      sku: variant.sku,
      title: variant.title,
      options: variant.options,
      priceMinor: variant.priceMinor,
      currency,
      active: variant.active,
      onHand,
      reserved,
      available: onHand - reserved,
      lowStockThreshold: inventory?.lowStockThreshold ?? 0,
      createdAt: variant.createdAt.toISOString(),
      updatedAt: variant.updatedAt.toISOString()
    };
    const list = variantsByProduct.get(variant.productId) ?? [];
    list.push(entry);
    variantsByProduct.set(variant.productId, list);
  }

  const imagesByProduct = new Map<string, CatalogProduct["images"]>();
  for (const { image } of imageRows) {
    const list = imagesByProduct.get(image.productId) ?? [];
    list.push({
      id: image.id,
      productId: image.productId,
      r2Key: image.r2Key,
      url: image.url,
      alt: image.alt,
      sortOrder: image.sortOrder
    });
    imagesByProduct.set(image.productId, list);
  }

  return productRows.map(({ product, category }) => ({
    id: product.id,
    slug: product.slug,
    title: product.title,
    description: product.description,
    categoryId: product.categoryId,
    categorySlug: category.slug,
    categoryName: category.name,
    status: product.status,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
    images: imagesByProduct.get(product.id) ?? [],
    variants: variantsByProduct.get(product.id) ?? []
  }));
}

/** Read-only active catalog join (20 seeded products / 20 variants / 3 categories). */
export async function listActiveCatalog(categorySlug?: string): Promise<CatalogProduct[]> {
  const { db } = getPool();
  const productRows = await db
    .select({
      product: products,
      category: categories
    })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(
      categorySlug
        ? and(eq(products.status, "active"), eq(categories.slug, categorySlug))
        : eq(products.status, "active")
    )
    .orderBy(asc(categories.sortOrder), asc(products.slug));
  return loadCatalogDetails(productRows);
}

/** Read-only active product by slug (returns null when absent or not active). */
export async function getActiveCatalogBySlug(slug: string): Promise<CatalogProduct | null> {
  const { db } = getPool();
  const productRows = await db
    .select({ product: products, category: categories })
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.slug, slug), eq(products.status, "active")))
    .limit(1);
  const result = await loadCatalogDetails(productRows);
  return result[0] ?? null;
}

/** Read-only product containing a variant id (any status; callers enforce availability). */
export async function getCatalogProductByVariantId(
  variantId: string
): Promise<CatalogProduct | null> {
  const { db } = getPool();
  const productRows = await db
    .select({ product: products, category: categories })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(eq(productVariants.id, variantId))
    .limit(1);
  const result = await loadCatalogDetails(productRows);
  return result[0] ?? null;
}

/** Read-only public category list ordered by sortOrder then slug. */
export async function listCategories(): Promise<CatalogCategory[]> {
  const { db } = getPool();
  const rows = await db
    .select()
    .from(categories)
    .orderBy(asc(categories.sortOrder), asc(categories.slug));
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }));
}

/**
 * Transactional row-lock primitive for inventory / reservation paths.
 * Locks the inventory_items row with SELECT ... FOR UPDATE, passes the locked
 * row and transaction to `work`, and commits only if `work` succeeds.
 */
export async function withInventoryRowLock<T>(
  variantId: string,
  work: (tx: DbTransaction, locked: typeof inventoryItems.$inferSelect) => Promise<T>
): Promise<T> {
  return withTransaction(async (tx) => {
    const rows = await tx
      .select()
      .from(inventoryItems)
      .where(eq(inventoryItems.variantId, variantId))
      .for("update");
    const locked = rows[0];
    if (!locked) {
      throw new Error(`Inventory item not found for variant ${variantId}`);
    }
    return work(tx, locked);
  });
}

/** Read-only frozen order snapshot + line items (checkout/payment writes stay dormant). */
export async function getFrozenOrderSnapshot(orderId: string) {
  const { db } = getPool();
  const rows = await db.select().from(orders).where(eq(orders.id, orderId));
  const order = rows[0];
  if (!order) return null;
  assertUsdSettlement(order.currency);
  assertOrderNumber(order.orderNumber);
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  return { order, items };
}

/** Read-only layer-1 webhook dedupe lookup (composite provider + event_id). */
export async function hasWebhookEvent(
  provider: PaymentProvider,
  eventId: string
): Promise<boolean> {
  const { db } = getPool();
  const rows = await db
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId)));
  return rows.length > 0;
}

/** Read-only pending email outbox queue (delivery happens outside T103). */
export async function listPendingEmailOutbox(limit = 50) {
  const { db } = getPool();
  return db
    .select()
    .from(emailOutbox)
    .where(eq(emailOutbox.status, "pending"))
    .orderBy(asc(emailOutbox.createdAt))
    .limit(limit);
}
