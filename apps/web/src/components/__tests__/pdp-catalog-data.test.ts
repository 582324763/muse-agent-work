import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Category } from "@lumora/core/contracts";
import {
  InMemoryCatalogRepository,
  resetDomainRepositories,
  setCatalogRepository,
  type CatalogProductRecord
} from "@lumora/core/server";
import { GET as getProductBySlug } from "../../app/api/products/[slug]/route";
import {
  buildPdpHref,
  isSameOriginImageUrl,
  loadPdpProductData,
  PDP_PRODUCTS_PATH
} from "../pdp-catalog-data";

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
  imageUrls: string[];
  active?: boolean;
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
    images: options.imageUrls.map((url, index) => ({
      id: `50000000-0000-4000-8000-${options.id.slice(-8)}${String(index).padStart(4, "0")}`,
      productId: options.id,
      r2Key: `products/${options.slug}/image-${index}.webp`,
      url,
      alt: `${options.title} photo ${index + 1}`,
      sortOrder: index
    })),
    variants: [
      {
        id: `40000000-0000-4000-8000-${options.id.slice(-12)}`,
        productId: options.id,
        sku: options.slug.toUpperCase(),
        title: `${options.title} default`,
        options: { scent: "lavender", size: "200g" },
        priceMinor: options.priceMinor,
        currency: "USD",
        stockAvailable: options.stockAvailable,
        active: options.active ?? true,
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
    imageUrls: ["/images/lavender.webp", "/images/lavender-detail.webp"]
  }),
  product({
    id: "30000000-0000-4000-8000-000000000002",
    slug: "oak-pen-holder",
    title: "Oak Pen Holder",
    categoryId: DESK_ID,
    categorySlug: "desk",
    priceMinor: 2400,
    stockAvailable: 0,
    imageUrls: ["https://cdn.lumora.shop/products/oak-pen-holder/main.webp"]
  }),
  product({
    id: "30000000-0000-4000-8000-000000000003",
    slug: "inactive-variant-object",
    title: "Inactive Variant Object",
    categoryId: DESK_ID,
    categorySlug: "desk",
    priceMinor: 1900,
    stockAvailable: 10,
    imageUrls: ["/images/inactive.webp"],
    active: false
  })
];

beforeEach(() => {
  resetDomainRepositories();
  setCatalogRepository(new InMemoryCatalogRepository(products, categories));
});

describe("T203 PDP image origin guard (T201-F1 / T202 parity)", () => {
  it("accepts relative paths and rejects authority, control chars and absolute URLs", () => {
    expect(isSameOriginImageUrl("/images/lavender.webp")).toBe(true);
    expect(isSameOriginImageUrl("/images/a/b.webp?v=1")).toBe(true);
    for (const rejected of [
      "",
      "https://cdn.lumora.shop/products/main.webp",
      "http://lumora.invalid/images/a.webp",
      "//lumora.invalid/images/a.webp",
      "/\\lumora.invalid/images/a.webp",
      "\\\\lumora.invalid\\images\\a.webp",
      "/images/a\r\n.webp",
      "/images/a\t.webp",
      "/images/a\u001f.webp",
      "data:image/png;base64,AAAA"
    ]) {
      expect(isSameOriginImageUrl(rejected)).toBe(false);
    }
  });

  it("builds a same-origin relative PDP href", () => {
    expect(buildPdpHref("lavender-soy-candle")).toBe(`${PDP_PRODUCTS_PATH}/lavender-soy-candle`);
  });
});

describe("T203 PDP data parity with T104 /api/products/[slug]", () => {
  it("matches the T104 product detail API for price, stock and description", async () => {
    const view = await loadPdpProductData("lavender-soy-candle");
    const response = await getProductBySlug(
      new Request("http://localhost/api/products/lavender-soy-candle?displayCurrency=USD"),
      { params: Promise.resolve({ slug: "lavender-soy-candle" }) }
    );
    expect(response.status).toBe(200);
    const api = (await response.json()) as {
      data: {
        id: string;
        title: string;
        description: string;
        variants: { id: string; price: { amountMinor: number }; stockAvailable: number }[];
      };
    };

    expect(view.notFoundReason).toBeUndefined();
    expect(view.product?.id).toBe(api.data.id);
    expect(view.product?.title).toBe(api.data.title);
    expect(view.product?.description).toBe(api.data.description);
    expect(view.product?.category).toEqual({ id: SCENTS_ID, slug: "scents", name: "Home Scents" });
    expect(view.product?.variants).toHaveLength(1);
    expect(view.product?.variants[0]?.id).toBe(api.data.variants[0]?.id);
    expect(view.product?.variants[0]?.priceDisplay).toBe("$24.00");
    expect(view.product?.variants[0]?.stockAvailable).toBe(api.data.variants[0]?.stockAvailable);
    expect(view.product?.variants[0]?.options).toEqual([
      { name: "scent", value: "lavender" },
      { name: "size", value: "200g" }
    ]);
    expect(view.product?.images.map((image) => image.url)).toEqual([
      "/images/lavender.webp",
      "/images/lavender-detail.webp"
    ]);
  });

  it("drops rejected CDN images and exposes sold-out stock from T104", async () => {
    const view = await loadPdpProductData("oak-pen-holder");
    expect(view.notFoundReason).toBeUndefined();
    expect(view.product?.images).toEqual([]);
    expect(view.product?.variants[0]?.priceDisplay).toBe("$24.00");
    expect(view.product?.variants[0]?.stockAvailable).toBe(0);
  });
});

describe("T203 PDP unknown / malformed slug handling", () => {
  it("returns an in-page not-found reason for unknown or illegal slugs", async () => {
    const unknown = await loadPdpProductData("missing-object");
    expect(unknown.notFoundReason).toBe("unknown-product");
    expect(unknown.product).toBeUndefined();
    expect(unknown.categories).toHaveLength(2);

    for (const slug of [
      "a".repeat(65),
      "../lavender-soy-candle",
      "Lavender-Soy-Candle",
      "lavender_soy_candle",
      "lavender%2Fsoy",
      "lavender?x=1",
      ""
    ]) {
      const view = await loadPdpProductData(slug);
      expect(view.notFoundReason).toBe("invalid-slug");
      expect(view.product).toBeUndefined();
    }
  });

  it("rejects an illegal slug before touching the catalog repository", async () => {
    const repositoryAccess = vi.fn(async () => {
      throw new Error("repository must not be accessed for an invalid slug");
    });
    setCatalogRepository({
      listCategories: repositoryAccess,
      listActiveProducts: repositoryAccess,
      getActiveProductBySlug: repositoryAccess,
      findVariantById: repositoryAccess
    });

    const view = await loadPdpProductData("../lavender-soy-candle");

    expect(view).toEqual({
      slug: "../lavender-soy-candle",
      categories: [],
      notFoundReason: "invalid-slug"
    });
    expect(repositoryAccess).not.toHaveBeenCalled();
  });

  it("treats a product with no active USD variant as not found", async () => {
    const view = await loadPdpProductData("inactive-variant-object");
    expect(view.notFoundReason).toBe("unknown-product");
    expect(view.product).toBeUndefined();
  });
});
