import { beforeEach, describe, expect, it } from "vitest";
import { CategoryFixture, ProductListItemFixture } from "@lumora/core/fixtures";
import {
  InMemoryCatalogRepository,
  resetDomainRepositories,
  setCatalogRepository,
  type CatalogProductRecord
} from "@lumora/core/server";
import { loadHomeCatalogData } from "../home-catalog-data";

const IMAGE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VARIANT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function productWithImage(imageUrl: string): CatalogProductRecord {
  const fixture = ProductListItemFixture;
  return {
    ...fixture,
    description: fixture.description,
    categorySlug: CategoryFixture.slug,
    status: "active",
    seoTitle: fixture.seoTitle ?? null,
    seoDescription: fixture.seoDescription ?? null,
    images: [
      {
        id: IMAGE_ID,
        productId: fixture.id,
        r2Key: "products/lavender-soy-candle/main.webp",
        url: imageUrl,
        alt: "Lavender soy candle",
        sortOrder: 0
      }
    ],
    variants: [
      {
        id: VARIANT_ID,
        productId: fixture.id,
        sku: "LUM-CANDLE-LAV-200",
        title: "Lavender Candle 200g",
        options: { scent: "lavender", size: "200g" },
        priceMinor: 2400,
        currency: "USD",
        stockAvailable: 50,
        active: true,
        createdAt: fixture.createdAt,
        updatedAt: fixture.updatedAt
      }
    ]
  };
}

async function loadWithImage(imageUrl: string) {
  setCatalogRepository(
    new InMemoryCatalogRepository([productWithImage(imageUrl)], [CategoryFixture])
  );
  const data = await loadHomeCatalogData();
  expect(data.products).toHaveLength(1);
  return data.products[0];
}

beforeEach(() => {
  resetDomainRepositories();
});

describe("home catalog image origin guard", () => {
  it.each(["/images/a.webp", "/products/lavender/main.webp?v=1#top"])(
    "allows same-origin single-slash path %j",
    async (imageUrl) => {
      const product = await loadWithImage(imageUrl);
      expect(product?.imageUrl).toBe(imageUrl);
      expect(product?.imageAlt).toBe("Lavender soy candle");
    }
  );

  it.each([
    "//cdn.example/a.webp",
    "/\\cdn.example/a.webp",
    "/\t/cdn.example/a.webp",
    "/\r\n\\cdn.example/a.webp",
    "/\n\t/cdn.example/a.webp",
    "http://cdn.example/a.webp",
    "https://cdn.example/a.webp",
    "https://lumora.invalid/a.webp",
    "data:image/webp;base64,AAA",
    "javascript:alert(1)",
    ""
  ])("rejects external or unsafe image %j and falls back to placeholder", async (imageUrl) => {
    const product = await loadWithImage(imageUrl);
    expect(product).toBeDefined();
    expect(product?.imageUrl).toBeUndefined();
    expect(product?.imageAlt).toBe("Lavender soy candle");
  });

  it.each([
    "//lumora.invalid/a.webp",
    "///lumora.invalid/a.webp",
    "/\\lumora.invalid/a.webp",
    "\\\\lumora.invalid/a.webp",
    "/\t/lumora.invalid/a.webp",
    "/\r\n\\lumora.invalid/a.webp",
    "/\n\t/lumora.invalid/a.webp"
  ])("rejects sentinel-authority bypass %j and falls back to placeholder", async (imageUrl) => {
    const product = await loadWithImage(imageUrl);
    expect(product).toBeDefined();
    expect(product?.imageUrl).toBeUndefined();
    expect(product?.imageAlt).toBe("Lavender soy candle");
  });
});
