import { beforeEach, describe, expect, it } from "vitest";
import type { Category } from "@lumora/core/contracts";
import {
  InMemoryCatalogRepository,
  resetDomainRepositories,
  setCatalogRepository,
  type CatalogProductRecord
} from "@lumora/core/server";
import { GET as getProducts } from "../../app/api/products/route";
import {
  buildPlpHref,
  calculateTotalPages,
  clampPage,
  loadPlpCatalogData,
  normalizeCategorySlug,
  normalizePlpQuery,
  paginationWindow,
  PLP_COLLECTIONS_PATH,
  PLP_PAGE_SIZE,
  toProductApiQuery
} from "../plp-catalog-data";

const T0 = "2026-12-01T00:00:00.000Z";
const SCENTS_ID = "10000000-0000-4000-8000-000000000001";
const DESK_ID = "10000000-0000-4000-8000-000000000002";

const categories: Category[] = [
  {
    id: SCENTS_ID,
    slug: "scents",
    name: "Home Scents",
    description: "Candles and room sprays.",
    sortOrder: 1,
    createdAt: T0,
    updatedAt: T0
  },
  {
    id: DESK_ID,
    slug: "desk",
    name: "Desk Objects",
    description: "Objects for the workspace.",
    sortOrder: 2,
    createdAt: T0,
    updatedAt: T0
  }
];

function product(options: {
  id: string;
  slug: string;
  title: string;
  categoryId: string;
  categorySlug: string;
  priceMinor: number;
  stockAvailable: number;
  imageUrl: string;
}): CatalogProductRecord {
  return {
    id: options.id,
    slug: options.slug,
    title: options.title,
    description: `${options.title} description`,
    categoryId: options.categoryId,
    categorySlug: options.categorySlug,
    status: "active",
    seoTitle: null,
    seoDescription: null,
    createdAt: T0,
    updatedAt: T0,
    images: [
      {
        id: `50000000-0000-4000-8000-${options.id.slice(-12)}`,
        productId: options.id,
        r2Key: `products/${options.slug}/main.webp`,
        url: options.imageUrl,
        alt: `${options.title} photo`,
        sortOrder: 0
      }
    ],
    variants: [
      {
        id: `40000000-0000-4000-8000-${options.id.slice(-12)}`,
        productId: options.id,
        sku: options.slug.toUpperCase(),
        title: `${options.title} default`,
        options: { size: "one-size" },
        priceMinor: options.priceMinor,
        currency: "USD",
        stockAvailable: options.stockAvailable,
        active: true,
        createdAt: T0,
        updatedAt: T0
      }
    ]
  };
}

const products: CatalogProductRecord[] = [
  product({
    id: "30000000-0000-4000-8000-000000000001",
    slug: "lavender-soy-candle",
    title: "Lavender Soy Candle",
    categoryId: SCENTS_ID,
    categorySlug: "scents",
    priceMinor: 2400,
    stockAvailable: 60,
    imageUrl: "/images/lavender.webp"
  }),
  product({
    id: "30000000-0000-4000-8000-000000000002",
    slug: "oak-pen-holder",
    title: "Oak Pen Holder",
    categoryId: DESK_ID,
    categorySlug: "desk",
    priceMinor: 2400,
    stockAvailable: 0,
    imageUrl: "https://cdn.lumora.shop/products/oak-pen-holder/main.webp"
  }),
  product({
    id: "30000000-0000-4000-8000-000000000003",
    slug: "linen-room-spray",
    title: "Linen Room Spray",
    categoryId: SCENTS_ID,
    categorySlug: "scents",
    priceMinor: 1800,
    stockAvailable: 4,
    imageUrl: "//lumora.invalid/products/linen/main.webp"
  })
];

beforeEach(() => {
  resetDomainRepositories();
  setCatalogRepository(new InMemoryCatalogRepository(products, categories));
});

describe("T202 PLP query normalization", () => {
  it("falls back to contract defaults for invalid sort, page, q and inStockOnly", () => {
    expect(
      normalizePlpQuery({
        q: "   ",
        sort: "cheapest-first",
        page: "-3",
        inStockOnly: "yes"
      })
    ).toEqual({ sort: "featured", page: 1 });
  });

  it("trims and clamps search keywords to the contract max length", () => {
    const longKeyword = `  ${"a".repeat(150)}  `;
    expect(normalizePlpQuery({ q: longKeyword }).q).toBe("a".repeat(120));
  });

  it("builds a valid SoftLaunchProductListQuerySchema request", () => {
    const query = toProductApiQuery(
      normalizePlpQuery({ q: "candle", sort: "price_asc", page: "2", inStockOnly: "true" }),
      "scents"
    );
    expect(query).toEqual({
      q: "candle",
      category: "scents",
      sort: "price_asc",
      page: 2,
      pageSize: PLP_PAGE_SIZE,
      inStockOnly: true,
      displayCurrency: "USD"
    });
  });

  it("normalizes safe collection slugs and rejects overlong or unsafe values", () => {
    expect(normalizeCategorySlug("  Scents ")).toBe("scents");
    expect(normalizeCategorySlug("desk-objects")).toBe("desk-objects");
    expect(normalizeCategorySlug("a".repeat(120))).toBe("a".repeat(120));
    expect(normalizeCategorySlug("a".repeat(121))).toBeUndefined();
    expect(normalizeCategorySlug("../scents")).toBeUndefined();
    expect(normalizeCategorySlug("scents/desk")).toBeUndefined();
    expect(normalizeCategorySlug("")).toBeUndefined();
    expect(normalizeCategorySlug(undefined)).toBeUndefined();
  });
});

describe("T202 PLP data parity with T104 /api/products", () => {
  it("matches /api/products for category, sort, pagination and totals", async () => {
    const params = { sort: "price_asc", page: "1", inStockOnly: "true" };
    const view = await loadPlpCatalogData({ slug: "scents", params });
    const apiUrl =
      `http://localhost/api/products?category=scents&sort=price_asc&page=1` +
      `&pageSize=${PLP_PAGE_SIZE}&inStockOnly=true&displayCurrency=USD`;
    const response = await getProducts(new Request(apiUrl));
    expect(response.status).toBe(200);
    const api = (await response.json()) as {
      data: { items: { slug: string }[]; page: number; pageSize: number; total: number };
    };

    expect(view.total).toBe(api.data.total);
    expect(view.pageSize).toBe(api.data.pageSize);
    expect(view.query.page).toBe(api.data.page);
    expect(view.products.map((item) => item.slug)).toEqual(api.data.items.map((item) => item.slug));
    expect(view.products.map((item) => item.slug)).toEqual([
      "linen-room-spray",
      "lavender-soy-candle"
    ]);
    expect(view.category?.slug).toBe("scents");
  });

  it("filters by keyword through the catalog service and exposes empty guidance", async () => {
    const found = await loadPlpCatalogData({ params: { q: "oak" } });
    expect(found.products.map((item) => item.slug)).toEqual(["oak-pen-holder"]);
    expect(found.products[0]?.priceDisplay).toBe("$24.00");
    expect(found.products[0]?.stockAvailable).toBe(0);

    const none = await loadPlpCatalogData({ params: { q: "no-such-object" } });
    expect(none.total).toBe(0);
    expect(none.products).toEqual([]);
    expect(none.emptyReason).toBe("no-results");
  });

  it("distinguishes out-of-range pages and unknown collections", async () => {
    const outOfRange = await loadPlpCatalogData({ params: { page: "99" } });
    expect(outOfRange.total).toBe(3);
    expect(outOfRange.totalPages).toBe(1);
    expect(outOfRange.emptyReason).toBe("page-out-of-range");
    expect(clampPage(outOfRange.query.page, outOfRange.totalPages)).toBe(1);

    const unknown = await loadPlpCatalogData({ slug: "missing-collection", params: {} });
    expect(unknown.emptyReason).toBe("unknown-category");
    expect(unknown.products).toEqual([]);
  });

  it("returns the unknown-category empty state for overlong or unsafe slugs", async () => {
    for (const slug of [
      "a".repeat(121),
      `${"a".repeat(120)}/x`,
      "../scents",
      "scents%2Fdesk",
      "scents?"
    ]) {
      const view = await loadPlpCatalogData({ slug, params: { page: "2" } });
      expect(view.emptyReason).toBe("unknown-category");
      expect(view.products).toEqual([]);
      expect(view.total).toBe(0);
      expect(view.totalPages).toBe(1);
      expect(view.basePath).toBe(PLP_COLLECTIONS_PATH);
    }
  });

  it("enforces the T201-F1 dual sentinel image origin guard", async () => {
    const view = await loadPlpCatalogData({ params: {} });
    const bySlug = new Map(view.products.map((item) => [item.slug, item]));

    expect(bySlug.get("lavender-soy-candle")?.imageUrl).toBe("/images/lavender.webp");
    expect(bySlug.get("lavender-soy-candle")?.imageAlt).toBe("Lavender Soy Candle photo");
    expect(bySlug.get("oak-pen-holder")?.imageUrl).toBeUndefined();
    expect(bySlug.get("linen-room-spray")?.imageUrl).toBeUndefined();
  });

  it("rejects raw control characters and all non-same-origin image URLs", async () => {
    const blockedImageUrls = [
      "/images/control-null\u0000.webp",
      "/images/control-soh\u0001.webp",
      "/images/control-del\u007f.webp",
      "/images/control-c1\u0085.webp",
      "/\\evil.invalid/x.webp",
      "//evil.invalid/x.webp",
      "https://cdn.lumora.shop/x.webp",
      "javascript:alert(1)"
    ];
    const guardedProducts = blockedImageUrls.map((imageUrl, index) =>
      product({
        id: `30000000-0000-4000-8000-00000000010${index}`,
        slug: `guarded-image-${index}`,
        title: `Guarded Image ${index}`,
        categoryId: SCENTS_ID,
        categorySlug: "scents",
        priceMinor: 1000 + index,
        stockAvailable: 1,
        imageUrl
      })
    );
    guardedProducts.push(
      product({
        id: "30000000-0000-4000-8000-000000000199",
        slug: "allowed-image",
        title: "Allowed Image",
        categoryId: SCENTS_ID,
        categorySlug: "scents",
        priceMinor: 1900,
        stockAvailable: 1,
        imageUrl: "/images/allowed.webp"
      })
    );
    setCatalogRepository(new InMemoryCatalogRepository(guardedProducts, categories));

    const view = await loadPlpCatalogData({ params: {} });
    const bySlug = new Map(view.products.map((item) => [item.slug, item]));
    for (let index = 0; index < blockedImageUrls.length; index += 1) {
      expect(bySlug.get(`guarded-image-${index}`)?.imageUrl).toBeUndefined();
    }
    expect(bySlug.get("allowed-image")?.imageUrl).toBe("/images/allowed.webp");
  });
});

describe("T202 PLP href and pagination helpers", () => {
  it("preserves active filters and resets page when switching collections", () => {
    const state = normalizePlpQuery({
      q: "candle",
      sort: "price_desc",
      page: "3",
      inStockOnly: "true"
    });
    const href = buildPlpHref("/en/collections/desk", state, { page: 1 });
    expect(href).toBe("/en/collections/desk?q=candle&sort=price_desc&inStockOnly=true");
  });

  it("computes total pages and a compact desktop page window", () => {
    expect(calculateTotalPages(0, 12)).toBe(1);
    expect(calculateTotalPages(25, 12)).toBe(3);
    expect(paginationWindow(1, 3)).toEqual([1, 2, 3]);
    expect(paginationWindow(10, 12)).toEqual([1, "ellipsis", 8, 9, 10, 11, 12]);
  });

  it("centers a five-page window for first, middle, last and clamped pages", () => {
    expect(paginationWindow(1, 12)).toEqual([1, 2, 3, 4, 5, "ellipsis", 12]);
    expect(paginationWindow(2, 12)).toEqual([1, 2, 3, 4, 5, "ellipsis", 12]);
    expect(paginationWindow(6, 12)).toEqual([1, "ellipsis", 4, 5, 6, 7, 8, "ellipsis", 12]);
    expect(paginationWindow(12, 12)).toEqual([1, "ellipsis", 8, 9, 10, 11, 12]);
    expect(paginationWindow(99, 12)).toEqual([1, "ellipsis", 8, 9, 10, 11, 12]);
  });

  it("lists every page when the total page count is small", () => {
    expect(paginationWindow(1, 1)).toEqual([1]);
    expect(paginationWindow(7, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(paginationWindow(4, 8)).toEqual([1, "ellipsis", 2, 3, 4, 5, 6, "ellipsis", 8]);
  });

  it("clamps summary pages to the paginator bounds", () => {
    expect(clampPage(99, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(2, 3)).toBe(2);
    expect(clampPage(99, 1)).toBe(1);
  });
});
