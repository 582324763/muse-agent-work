import { describe, expect, it, vi } from "vitest";
import type { CatalogCategory, CatalogProduct } from "./dal.js";
import { DbCatalogRepository, type CatalogDataSource } from "./catalog-repository.js";

const T0 = "2026-12-01T00:00:00.000Z";
const CATEGORY_ID = "10000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "20000000-0000-4000-8000-000000000001";
const VARIANT_ID = "30000000-0000-4000-8000-000000000001";
const IMAGE_ID = "40000000-0000-4000-8000-000000000001";

const rawCategory = {
  id: CATEGORY_ID,
  slug: "scents",
  name: "Home Scents",
  description: null,
  sortOrder: 1,
  createdAt: T0,
  updatedAt: T0,
  cost: 9001,
  supplier: "internal-category-supplier",
  internalNote: "internal-category-note"
};

const rawVariant = {
  id: VARIANT_ID,
  productId: PRODUCT_ID,
  sku: "LUM-DB-001",
  title: "Test Candle 200g",
  options: { size: "200g" },
  priceMinor: 2400,
  currency: "USD" as const,
  active: true,
  onHand: 17,
  reserved: 3,
  available: 14,
  lowStockThreshold: 5,
  createdAt: T0,
  updatedAt: T0,
  cost: 1234,
  supplier: "internal-variant-supplier",
  costPriceMinor: 1234
};

const rawImage = {
  id: IMAGE_ID,
  productId: PRODUCT_ID,
  r2Key: "catalog/test-candle.webp",
  url: "https://cdn.example.test/test-candle.webp",
  alt: "Test Candle",
  sortOrder: 1,
  storageBucket: "internal-bucket",
  cost: 1
};

const rawProduct = {
  id: PRODUCT_ID,
  slug: "test-candle",
  title: "Test Candle",
  description: "Synthetic catalog item",
  categoryId: CATEGORY_ID,
  categorySlug: "scents",
  categoryName: "Home Scents",
  status: "active" as const,
  seoTitle: null,
  seoDescription: null,
  createdAt: T0,
  updatedAt: T0,
  images: [rawImage],
  variants: [rawVariant],
  cost: 4321,
  supplier: "internal-product-supplier",
  costPriceMinor: 4321
};

const product = rawProduct as unknown as CatalogProduct;
const category = rawCategory as unknown as CatalogCategory;

const expectedVariant = {
  id: VARIANT_ID,
  productId: PRODUCT_ID,
  sku: "LUM-DB-001",
  title: "Test Candle 200g",
  options: { size: "200g" },
  priceMinor: 2400,
  currency: "USD",
  stockAvailable: 14,
  active: true,
  createdAt: T0,
  updatedAt: T0
};

const expectedImage = {
  id: IMAGE_ID,
  productId: PRODUCT_ID,
  r2Key: "catalog/test-candle.webp",
  url: "https://cdn.example.test/test-candle.webp",
  alt: "Test Candle",
  sortOrder: 1
};

const expectedProduct = {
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
  images: [expectedImage],
  variants: [expectedVariant]
};

function createDataSource(): CatalogDataSource {
  return {
    listCategories: vi.fn(async () => [category]),
    listActiveCatalog: vi.fn(async () => [product]),
    getActiveCatalogBySlug: vi.fn(async (slug: string) => (slug === product.slug ? product : null)),
    getCatalogProductByVariantId: vi.fn(async (variantId: string) =>
      variantId === VARIANT_ID ? product : null
    )
  };
}

describe("DbCatalogRepository field whitelisting", () => {
  it("maps categories to their public fields only", async () => {
    const repository = new DbCatalogRepository(createDataSource());
    const result = await repository.listCategories();

    expect(result).toEqual([
      {
        id: CATEGORY_ID,
        slug: "scents",
        name: "Home Scents",
        sortOrder: 1,
        createdAt: T0,
        updatedAt: T0
      }
    ]);
    expect(Object.keys(result[0]!).sort()).toEqual([
      "createdAt",
      "id",
      "name",
      "slug",
      "sortOrder",
      "updatedAt"
    ]);
  });

  it("strips inventory, cost, supplier and category internals from product lists", async () => {
    const repository = new DbCatalogRepository(createDataSource());
    const [result] = await repository.listActiveProducts();

    expect(result).toEqual(expectedProduct);
    expect(Object.keys(result!).sort()).toEqual([
      "categoryId",
      "categorySlug",
      "createdAt",
      "description",
      "id",
      "images",
      "seoDescription",
      "seoTitle",
      "slug",
      "status",
      "title",
      "updatedAt",
      "variants"
    ]);
    expect(Object.keys(result!.variants[0]!).sort()).toEqual([
      "active",
      "createdAt",
      "currency",
      "id",
      "options",
      "priceMinor",
      "productId",
      "sku",
      "stockAvailable",
      "title",
      "updatedAt"
    ]);
    expect(Object.keys(result!.images[0]!).sort()).toEqual([
      "alt",
      "id",
      "productId",
      "r2Key",
      "sortOrder",
      "url"
    ]);
    const serialized = JSON.stringify(result);
    for (const internal of [
      "onHand",
      "reserved",
      "lowStockThreshold",
      "categoryName",
      "cost",
      "supplier",
      "storageBucket",
      "costPriceMinor",
      "internalNote"
    ]) {
      expect(serialized).not.toContain(`"${internal}"`);
    }
  });

  it("strips internal fields from slug lookups and preserves null for misses", async () => {
    const source = createDataSource();
    const repository = new DbCatalogRepository(source);

    expect(await repository.getActiveProductBySlug("test-candle")).toEqual(expectedProduct);
    expect(await repository.getActiveProductBySlug("missing")).toBeNull();
    expect(source.getActiveCatalogBySlug).toHaveBeenCalledWith("test-candle");
    expect(source.getActiveCatalogBySlug).toHaveBeenCalledWith("missing");
  });

  it("strips internal fields from variant lookups and preserves null for misses", async () => {
    const source = createDataSource();
    const repository = new DbCatalogRepository(source);

    expect(await repository.findVariantById(VARIANT_ID)).toEqual({
      product: expectedProduct,
      variant: expectedVariant
    });
    expect(await repository.findVariantById("missing")).toBeNull();
    expect(source.getCatalogProductByVariantId).toHaveBeenCalledWith(VARIANT_ID);
    expect(source.getCatalogProductByVariantId).toHaveBeenCalledWith("missing");
  });
});
