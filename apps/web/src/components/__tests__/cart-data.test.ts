import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createCartService,
  InMemoryCartRepository,
  InMemoryCatalogRepository,
  resetDomainRepositories,
  setCartRepository,
  setCatalogRepository,
  type CatalogProductRecord
} from "@lumora/core/server";
import type { Category } from "@lumora/core/contracts";
import {
  cartErrorMessage,
  formatUsdMinor,
  hasDisappearedCartItems,
  parseCartResponse,
  resolveCartLoad
} from "../cart-context";
import { loadCartThumbnails } from "../cart-catalog-images";
import enMessages from "../../messages/en.json";

const COMPONENTS_DIR = fileURLToPath(new URL("..", import.meta.url));
const T0 = "2026-12-01T00:00:00.000Z";
const SCENTS_ID = "10000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "30000000-0000-4000-8000-000000000001";
const VARIANT_ID = "40000000-0000-4000-8000-000000000001";

const categories: Category[] = [
  {
    id: SCENTS_ID,
    slug: "scents",
    name: "Home Scents",
    description: "Candles and room sprays.",
    sortOrder: 1,
    createdAt: T0,
    updatedAt: T0
  }
];

const products: CatalogProductRecord[] = [
  {
    id: PRODUCT_ID,
    slug: "lavender-soy-candle",
    title: "Lavender Soy Candle",
    description: "A calm candle.",
    categoryId: SCENTS_ID,
    categorySlug: "scents",
    status: "active",
    seoTitle: null,
    seoDescription: null,
    createdAt: T0,
    updatedAt: T0,
    images: [
      {
        id: "50000000-0000-4000-8000-000000000001",
        productId: PRODUCT_ID,
        r2Key: "products/lavender-soy-candle/main.webp",
        url: "/images/lavender.webp",
        alt: "Lavender Soy Candle photo",
        sortOrder: 0
      },
      {
        id: "50000000-0000-4000-8000-000000000002",
        productId: PRODUCT_ID,
        r2Key: "products/lavender-soy-candle/cdn.webp",
        url: "https://cdn.lumora.shop/products/main.webp",
        alt: "Rejected CDN photo",
        sortOrder: 1
      }
    ],
    variants: [
      {
        id: VARIANT_ID,
        productId: PRODUCT_ID,
        sku: "LAV-SOY",
        title: "Lavender Soy Candle default",
        options: { scent: "lavender" },
        priceMinor: 2400,
        currency: "USD",
        stockAvailable: 10,
        active: true,
        createdAt: T0,
        updatedAt: T0
      }
    ]
  }
];

beforeEach(() => {
  resetDomainRepositories();
  setCatalogRepository(new InMemoryCatalogRepository(products, categories));
  setCartRepository(new InMemoryCartRepository());
});

describe("T204 cart API alignment (T104 /api/cart frozen contract)", () => {
  it("parses a real server-recomputed Cart envelope without client-side price computation", async () => {
    const tokenHash = "a".repeat(64);
    const cart = await createCartService().addItem(tokenHash, {
      variantId: VARIANT_ID,
      quantity: 2
    });
    const parsed = await parseCartResponse(Response.json({ data: cart }));

    expect(parsed.error).toBeUndefined();
    expect(parsed.cart?.items).toHaveLength(1);
    expect(parsed.cart?.items[0]?.lineSubtotal).toEqual({ amountMinor: 4800, currency: "USD" });
    expect(parsed.cart?.quote.subtotal).toEqual({ amountMinor: 4800, currency: "USD" });
    expect(parsed.cart?.quote.grandTotal).toEqual({ amountMinor: 4800, currency: "USD" });
    expect(parsed.cart?.quote.shippingTotal.amountMinor).toBe(0);
    expect(parsed.cart?.quote.taxTotal.amountMinor).toBe(0);
    expect(formatUsdMinor(parsed.cart?.quote.subtotal.amountMinor ?? 0)).toBe("$48.00");
  });

  it("maps frozen error envelopes and transport/shape failures to honest messages", async () => {
    const unauthorized = await parseCartResponse(
      Response.json(
        {
          error: {
            code: "UNAUTHENTICATED",
            message: "Authentication is required.",
            requestId: "r1"
          }
        },
        { status: 401 }
      )
    );
    expect(unauthorized.error?.code).toBe("UNAUTHENTICATED");
    expect(unauthorized.error?.message).toBeTruthy();
    expect(unauthorized.error?.message).not.toContain("cart.errors.");

    const serverError = await parseCartResponse(
      Response.json(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "An unexpected error occurred.",
            requestId: "r2"
          }
        },
        { status: 500 }
      )
    );
    expect(serverError.error?.code).toBe("INTERNAL_ERROR");
    expect(serverError.error?.message).toBe(cartErrorMessage("INTERNAL_ERROR"));

    const invalidJson = await parseCartResponse(new Response("not-json", { status: 502 }));
    expect(invalidJson.error?.code).toBe("NETWORK_ERROR");

    const malformed = await parseCartResponse(Response.json({ data: { items: [] } }));
    expect(malformed.error?.code).toBe("UNKNOWN");
  });

  it("formats USD display only and keeps a neutral fallback for unknown error codes", () => {
    expect(formatUsdMinor(0)).toBe("$0.00");
    expect(formatUsdMinor(123456)).toBe("$1,234.56");
    expect(formatUsdMinor(-1)).toBe(cartErrorMessage("UNKNOWN"));
    expect(cartErrorMessage("SOME_NEW_CODE" as "UNKNOWN")).toBe(cartErrorMessage("UNKNOWN"));
  });
});

describe("T204 thumbnail origin guard (T201-F1 / T202 / T203 parity)", () => {
  it("keeps only same-origin guarded catalog images", async () => {
    const thumbnails = await loadCartThumbnails();
    expect(thumbnails[PRODUCT_ID]).toEqual({
      url: "/images/lavender.webp",
      alt: "Lavender Soy Candle photo"
    });
  });
});

describe("T204 en-US messages and T205 lock parity", () => {
  it("resolves every static cart t() key and has no bare keys or forbidden locale strings", () => {
    const files = [
      "cart-context.tsx",
      "cart-line-item.tsx",
      "cart-drawer-content.tsx",
      "cart-page-content.tsx",
      "cart-view.tsx",
      "cart-catalog-images.ts",
      "pdp-purchase-panel.tsx",
      "storefront-header.tsx",
      "storefront-shell.tsx"
    ];
    const bareKeyPattern = /^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)+$/;
    const cartSection = (enMessages as Record<string, unknown>)["cart"] as Record<string, unknown>;
    expect(cartSection).toBeDefined();

    const keys = new Set<string>();
    for (const file of files) {
      const source = readFileSync(join(COMPONENTS_DIR, file), "utf8");
      expect(source, `${file} must not contain other locale prefixes`).not.toMatch(
        /\/(de|fr)(\/|"|')/
      );
      expect(source, `${file} must not contain other currencies`).not.toMatch(/\b(EUR|GBP)\b/);
      for (const match of source.matchAll(/\bt\(\s*"([^"]+)"\s*\)/g)) {
        keys.add(match[1]!);
      }
    }
    expect(keys.size).toBeGreaterThan(30);
    for (const key of keys) {
      const resolved = key.split(".").reduce<unknown>((node, segment) => {
        if (node === null || typeof node !== "object") return undefined;
        return (node as Record<string, unknown>)[segment];
      }, enMessages);
      expect(typeof resolved, `missing message ${key}`).toBe("string");
      expect(String(resolved).trim().length).toBeGreaterThan(0);
      expect(String(resolved)).not.toMatch(bareKeyPattern);
    }
  });
});

describe("T204 cart reconciliation pure logic", () => {
  it("does not report stale items for an intentional removal", async () => {
    const cart = await createCartService().addItem("a".repeat(64), {
      variantId: VARIANT_ID,
      quantity: 1
    });
    const secondVariantId = "40000000-0000-4000-8000-000000000002";
    const withTwoItems = {
      ...cart,
      items: [cart.items[0]!, { ...cart.items[0]!, variantId: secondVariantId }]
    };
    const afterRemoval = { ...withTwoItems, items: [withTwoItems.items[0]!] };

    expect(
      hasDisappearedCartItems(withTwoItems, afterRemoval, {
        intentionalVariantId: secondVariantId
      })
    ).toBe(false);
    expect(hasDisappearedCartItems(withTwoItems, afterRemoval)).toBe(true);
    expect(hasDisappearedCartItems(null, afterRemoval)).toBe(false);
    expect(hasDisappearedCartItems(withTwoItems, null)).toBe(false);
  });

  it("still reports a concurrently dropped item while another is intentionally removed", async () => {
    const cart = await createCartService().addItem("a".repeat(64), {
      variantId: VARIANT_ID,
      quantity: 1
    });
    const secondVariantId = "40000000-0000-4000-8000-000000000002";
    const withTwoItems = {
      ...cart,
      items: [cart.items[0]!, { ...cart.items[0]!, variantId: secondVariantId }]
    };
    const afterConcurrentDrop = { ...withTwoItems, items: [withTwoItems.items[0]!] };

    expect(
      hasDisappearedCartItems(withTwoItems, afterConcurrentDrop, {
        intentionalVariantId: withTwoItems.items[0]!.variantId
      })
    ).toBe(true);
  });

  it("resolves a GET 401 to an empty cart without masking other errors", async () => {
    const cart = await createCartService().addItem("a".repeat(64), {
      variantId: VARIANT_ID,
      quantity: 2
    });
    const unauthorized = await parseCartResponse(
      Response.json(
        {
          error: {
            code: "UNAUTHENTICATED",
            message: "Authentication is required.",
            requestId: "r1"
          }
        },
        { status: 401 }
      )
    );
    expect(resolveCartLoad(unauthorized)).toEqual({ kind: "cart", cart: null });

    const serverError = await parseCartResponse(
      Response.json(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "An unexpected error occurred.",
            requestId: "r2"
          }
        },
        { status: 500 }
      )
    );
    expect(resolveCartLoad(serverError)).toEqual({
      kind: "error",
      error: serverError.error
    });

    const loaded = await parseCartResponse(Response.json({ data: cart }));
    expect(resolveCartLoad(loaded)).toEqual({ kind: "cart", cart });
  });
});
