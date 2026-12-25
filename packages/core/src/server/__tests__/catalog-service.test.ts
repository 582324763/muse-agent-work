import { describe, expect, it } from "vitest";
import {
  CategorySchema,
  ProductDetailSchema,
  ProductListItemSchema,
  type Category
} from "../../contracts/index.js";
import { CatalogService } from "../domain/catalog-service.js";
import { DomainError } from "../domain/errors.js";
import { formatUsdMinor, multiplyMinor } from "../domain/money.js";
import {
  InMemoryCatalogRepository,
  type CatalogProductRecord,
  type CatalogVariantRecord
} from "../domain/repositories.js";

const T0 = "2026-12-01T00:00:00.000Z";
const T1 = "2026-12-02T00:00:00.000Z";
const T2 = "2026-12-03T00:00:00.000Z";
const T3 = "2026-12-04T00:00:00.000Z";

const CATEGORY_IDS = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002"
];

const categories: Category[] = [
  {
    id: CATEGORY_IDS[1]!,
    slug: "desk",
    name: "Desk Objects",
    sortOrder: 2,
    createdAt: T0,
    updatedAt: T0
  },
  {
    id: CATEGORY_IDS[0]!,
    slug: "scents",
    name: "Home Scents",
    description: "Candles and diffusers",
    sortOrder: 1,
    createdAt: T0,
    updatedAt: T0
  }
];

function variant(
  id: string,
  productId: string,
  priceMinor: number,
  stockAvailable: number,
  active = true,
  createdAt = T0
): CatalogVariantRecord {
  return {
    id,
    productId,
    sku: `SKU-${id}`,
    title: `Variant ${id}`,
    options: { size: "one-size" },
    priceMinor,
    currency: "USD",
    stockAvailable,
    active,
    createdAt,
    updatedAt: createdAt
  };
}

function product(
  id: string,
  slug: string,
  title: string,
  categoryId: string,
  categorySlug: string,
  createdAt: string,
  variants: CatalogVariantRecord[],
  status: CatalogProductRecord["status"] = "active"
): CatalogProductRecord {
  return {
    id,
    slug,
    title,
    description: `${title} description`,
    categoryId,
    categorySlug,
    status,
    seoTitle: `${title} | Lumora`,
    seoDescription: null,
    createdAt,
    updatedAt: createdAt,
    images: [
      {
        id: `img-${id}`,
        productId: id,
        r2Key: `products/${slug}/main.webp`,
        url: `https://cdn.example.com/products/${slug}/main.webp`,
        alt: title,
        sortOrder: 0
      }
    ],
    variants
  };
}

const products: CatalogProductRecord[] = [
  product("p1", "alpha-candle", "Alpha Candle", CATEGORY_IDS[0]!, "scents", T0, [
    variant("v1", "p1", 2400, 10),
    variant("v2", "p1", 1000, 50, false)
  ]),
  product("p2", "beta-diffuser", "Beta Diffuser", CATEGORY_IDS[0]!, "scents", T2, [
    variant("v3", "p2", 3200, 0)
  ]),
  product("p3", "gamma-tray", "Gamma Tray", CATEGORY_IDS[1]!, "desk", T1, [
    variant("v4", "p3", 1900, 5)
  ]),
  product("p4", "delta-stand", "Delta Stand", CATEGORY_IDS[1]!, "desk", T3, [
    variant("v5", "p4", 1900, 8)
  ]),
  product(
    "p5",
    "archived-item",
    "Archived Item",
    CATEGORY_IDS[1]!,
    "desk",
    T3,
    [variant("v6", "p5", 500, 10)],
    "archived"
  )
];

function service(): CatalogService {
  return new CatalogService(new InMemoryCatalogRepository(products, categories));
}

describe("CatalogService", () => {
  it("lists active products with safe USD display fields and no non-public data", async () => {
    const result = await service().listProducts({ sort: "featured", page: 1, pageSize: 20 });
    expect(result.total).toBe(4);
    expect(result.items.map((p) => p.slug)).toEqual([
      "alpha-candle",
      "beta-diffuser",
      "gamma-tray",
      "delta-stand"
    ]);
    for (const item of result.items) {
      expect(ProductListItemSchema.safeParse(item).success).toBe(true);
      expect("status" in item).toBe(false);
      const serialized = JSON.stringify(item);
      for (const forbidden of ["onHand", "reserved", "lowStockThreshold", "cost", "supplier"]) {
        expect(serialized).not.toContain(forbidden);
      }
      for (const v of item.variants) {
        expect(v.active).toBe(true);
        expect(v.price.currency).toBe("USD");
        expect(v.displayPrice?.display?.displayOnly).toBe(true);
        expect(v.displayPrice?.display?.currency).toBe("USD");
        expect(v.displayPrice?.amount.amountMinor).toBe(v.price.amountMinor);
      }
    }
    expect(result.items[0]?.variants).toHaveLength(1);
    expect(result.items[0]?.variants[0]?.id).toBe("v1");
  });

  it("filters by category, search query and inStockOnly", async () => {
    const svc = service();
    const byCategory = await svc.listProducts({
      category: "scents",
      sort: "featured",
      page: 1,
      pageSize: 20
    });
    expect(byCategory.total).toBe(2);
    expect(byCategory.items.map((p) => p.slug)).toEqual(["alpha-candle", "beta-diffuser"]);

    const byTitle = await svc.listProducts({
      q: "DIFFUSER",
      sort: "featured",
      page: 1,
      pageSize: 20
    });
    expect(byTitle.items.map((p) => p.slug)).toEqual(["beta-diffuser"]);

    const bySku = await svc.listProducts({ q: "SKU-v4", sort: "featured", page: 1, pageSize: 20 });
    expect(bySku.items.map((p) => p.slug)).toEqual(["gamma-tray"]);

    const inStock = await svc.listProducts({
      inStockOnly: true,
      sort: "featured",
      page: 1,
      pageSize: 20
    });
    expect(inStock.total).toBe(3);
    expect(inStock.items.map((p) => p.slug)).not.toContain("beta-diffuser");

    const allStock = await svc.listProducts({
      inStockOnly: false,
      sort: "featured",
      page: 1,
      pageSize: 20
    });
    expect(allStock.total).toBe(4);
    expect(allStock.items.map((p) => p.slug)).toContain("beta-diffuser");

    const empty = await svc.listProducts({
      q: "does-not-exist",
      sort: "featured",
      page: 1,
      pageSize: 20
    });
    expect(empty).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
  });

  it("sorts deterministically by price and newest, and paginates", async () => {
    const svc = service();
    const asc = await svc.listProducts({ sort: "price_asc", page: 1, pageSize: 20 });
    expect(asc.items.map((p) => p.slug)).toEqual([
      "delta-stand",
      "gamma-tray",
      "alpha-candle",
      "beta-diffuser"
    ]);
    const desc = await svc.listProducts({ sort: "price_desc", page: 1, pageSize: 20 });
    expect(desc.items.map((p) => p.slug)).toEqual([
      "beta-diffuser",
      "alpha-candle",
      "delta-stand",
      "gamma-tray"
    ]);
    const newest = await svc.listProducts({ sort: "newest", page: 1, pageSize: 20 });
    expect(newest.items.map((p) => p.slug)).toEqual([
      "delta-stand",
      "beta-diffuser",
      "gamma-tray",
      "alpha-candle"
    ]);
    const page2 = await svc.listProducts({ sort: "featured", page: 2, pageSize: 2 });
    expect(page2).toMatchObject({ page: 2, pageSize: 2, total: 4 });
    expect(page2.items.map((p) => p.slug)).toEqual(["gamma-tray", "delta-stand"]);
  });

  it("sorts products without active variants last for both price directions", async () => {
    const categoryId = CATEGORY_IDS[0]!;
    const unpriced = product("p6", "aaa-no-price", "No Price", categoryId, "scents", T3, [
      variant("v7", "p6", 100, 5, false)
    ]);
    const mid = product("p7", "mid-low", "Mid Low", categoryId, "scents", T3, [
      variant("v8", "p7", 1500, 1)
    ]);
    const high = product("p8", "zzz-high", "Zzz High", categoryId, "scents", T3, [
      variant("v9", "p8", 2500, 1)
    ]);
    const svc = new CatalogService(
      new InMemoryCatalogRepository([unpriced, high, mid], categories)
    );

    const asc = await svc.listProducts({ sort: "price_asc", page: 1, pageSize: 20 });
    expect(asc.items.map((p) => p.slug)).toEqual(["mid-low", "zzz-high", "aaa-no-price"]);
    const desc = await svc.listProducts({ sort: "price_desc", page: 1, pageSize: 20 });
    expect(desc.items.map((p) => p.slug)).toEqual(["zzz-high", "mid-low", "aaa-no-price"]);
    expect(desc.items[2]?.variants).toEqual([]);
  });

  it("returns product detail with active variants only, or null for missing/archived", async () => {
    const svc = service();
    const detail = await svc.getProductBySlug("alpha-candle");
    expect(detail).not.toBeNull();
    expect(ProductDetailSchema.safeParse(detail).success).toBe(true);
    expect(detail?.status).toBe("active");
    expect(detail?.variants.map((v) => v.id)).toEqual(["v1"]);
    expect(await svc.getProductBySlug("archived-item")).toBeNull();
    expect(await svc.getProductBySlug("unknown-slug")).toBeNull();
  });

  it("lists public categories in sortOrder order", async () => {
    const result = await service().listCategories();
    expect(result.map((c) => c.slug)).toEqual(["scents", "desk"]);
    for (const category of result) {
      expect(CategorySchema.safeParse(category).success).toBe(true);
    }
  });

  it("rejects non-USD display currency without conversion", async () => {
    await expect(
      service().listProducts({ sort: "featured", page: 1, pageSize: 20, displayCurrency: "EUR" })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" } satisfies Partial<DomainError>);
  });

  it("formats and multiplies integer minor units without floating-point error", () => {
    expect(formatUsdMinor(0)).toBe("$0.00");
    expect(formatUsdMinor(5)).toBe("$0.05");
    expect(formatUsdMinor(2400)).toBe("$24.00");
    expect(formatUsdMinor(123456789)).toBe("$1,234,567.89");
    expect(multiplyMinor(2400, 3)).toBe(7200);
    expect(multiplyMinor(1999, 99)).toBe(197901);
    expect(() => multiplyMinor(Number.MAX_SAFE_INTEGER, 2)).toThrowError(DomainError);
  });
});
