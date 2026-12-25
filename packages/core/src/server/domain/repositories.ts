import type { Category, ProductStatus } from "../../contracts/catalog.js";

/**
 * Public, client-safe catalog records. Cost, supplier, onHand, reserved and
 * lowStockThreshold are intentionally absent: only stockAvailable is exposed.
 */
export interface CatalogImageRecord {
  id: string;
  productId: string;
  r2Key: string;
  url: string;
  alt: string;
  sortOrder: number;
}

export interface CatalogVariantRecord {
  id: string;
  productId: string;
  sku: string;
  title: string;
  options: Record<string, string>;
  priceMinor: number;
  currency: "USD";
  stockAvailable: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogProductRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  categoryId: string;
  categorySlug: string;
  status: ProductStatus;
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: string;
  updatedAt: string;
  images: CatalogImageRecord[];
  variants: CatalogVariantRecord[];
}

export interface CatalogVariantLookup {
  product: CatalogProductRecord;
  variant: CatalogVariantRecord;
}

/** Read-only catalog port; production implementation lives in @lumora/db. */
export interface CatalogRepository {
  listCategories(): Promise<Category[]>;
  listActiveProducts(): Promise<CatalogProductRecord[]>;
  getActiveProductBySlug(slug: string): Promise<CatalogProductRecord | null>;
  findVariantById(variantId: string): Promise<CatalogVariantLookup | null>;
}

/** Server-side cart storage port (no prices, no inventory reservations). */
export interface StoredCart {
  id: string;
  items: { variantId: string; quantity: number }[];
  expiresAt: string;
  updatedAt: string;
}

export interface CartRepository {
  getOrCreate(cartTokenHash: string): Promise<StoredCart>;
  save(cartTokenHash: string, cart: StoredCart): Promise<void>;
  clear(cartTokenHash: string): Promise<void>;
}

const CART_TTL_MS = 86_400_000;

function cloneProduct(product: CatalogProductRecord): CatalogProductRecord {
  return {
    ...product,
    images: product.images.map((image) => ({ ...image })),
    variants: product.variants.map((variant) => ({
      ...variant,
      options: { ...variant.options }
    }))
  };
}

/** In-memory catalog repository for unit tests and DB-free local runs. */
export class InMemoryCatalogRepository implements CatalogRepository {
  constructor(
    private readonly products: readonly CatalogProductRecord[] = [],
    private readonly categories: readonly Category[] = []
  ) {}

  async listCategories(): Promise<Category[]> {
    return this.categories.map((category) => ({ ...category }));
  }

  async listActiveProducts(): Promise<CatalogProductRecord[]> {
    return this.products.filter((p) => p.status === "active").map(cloneProduct);
  }

  async getActiveProductBySlug(slug: string): Promise<CatalogProductRecord | null> {
    const found = this.products.find((p) => p.slug === slug && p.status === "active");
    return found ? cloneProduct(found) : null;
  }

  async findVariantById(variantId: string): Promise<CatalogVariantLookup | null> {
    for (const product of this.products) {
      const variant = product.variants.find((v) => v.id === variantId);
      if (variant) {
        return {
          product: cloneProduct(product),
          variant: { ...variant, options: { ...variant.options } }
        };
      }
    }
    return null;
  }
}

/** In-memory cart repository for unit tests and DB-free soft-launch runs. */
export class InMemoryCartRepository implements CartRepository {
  private readonly carts = new Map<string, StoredCart>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  async getOrCreate(cartTokenHash: string): Promise<StoredCart> {
    const existing = this.carts.get(cartTokenHash);
    if (existing && Date.parse(existing.expiresAt) > this.now().getTime()) {
      return {
        ...existing,
        items: existing.items.map((item) => ({ ...item }))
      };
    }
    const now = this.now().toISOString();
    const created: StoredCart = {
      id: `cart_${cartTokenHash.slice(0, 32)}`,
      items: [],
      expiresAt: new Date(this.now().getTime() + CART_TTL_MS).toISOString(),
      updatedAt: now
    };
    this.carts.set(cartTokenHash, created);
    return { ...created, items: [] };
  }

  async save(cartTokenHash: string, cart: StoredCart): Promise<void> {
    this.carts.set(cartTokenHash, {
      ...cart,
      items: cart.items.map((item) => ({ ...item }))
    });
  }

  async clear(cartTokenHash: string): Promise<void> {
    this.carts.delete(cartTokenHash);
  }
}
