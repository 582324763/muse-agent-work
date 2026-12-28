/**
 * T406-A test-only fixture data (PR-A scope).
 *
 * Deterministic catalog seed for the in-memory domain repositories registered by
 * tests/e2e/launcher.mjs before `next dev` serves its first request. No prices,
 * stock or copy are mocked at the HTTP layer: pages and /api/cart* read this data
 * through the real catalog/cart services.
 *
 * Records follow the repository ports in packages/core/src/server/domain/repositories.ts
 * (CatalogProductRecord / CatalogVariantRecord / Category). Images are intentionally
 * empty so the storefront renders its inline placeholder instead of requesting any
 * external asset.
 */

const SEED_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const seedCategories = [
  {
    id: "cat-ceramics",
    slug: "ceramics",
    name: "Ceramics",
    description: "Hand-finished stoneware for the table.",
    sortOrder: 1,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP
  },
  {
    id: "cat-textiles",
    slug: "textiles",
    name: "Textiles",
    description: "Woven linen pieces for the home.",
    sortOrder: 2,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP
  }
];

export const seedProducts = [
  {
    id: "prod-stoneware-mug",
    slug: "stoneware-mug",
    title: "Stoneware Mug",
    description: "A wheel-thrown mug with a matte sand glaze.",
    categoryId: "cat-ceramics",
    categorySlug: "ceramics",
    status: "active",
    seoTitle: null,
    seoDescription: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    images: [],
    variants: [
      {
        id: "var-stoneware-mug-12oz",
        productId: "prod-stoneware-mug",
        sku: "LM-MUG-12",
        title: "12 oz Sand",
        options: { size: "12 oz", color: "Sand" },
        priceMinor: 2800,
        currency: "USD",
        stockAvailable: 12,
        active: true,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP
      },
      {
        id: "var-stoneware-mug-16oz",
        productId: "prod-stoneware-mug",
        sku: "LM-MUG-16",
        title: "16 oz Clay",
        options: { size: "16 oz", color: "Clay" },
        priceMinor: 3400,
        currency: "USD",
        stockAvailable: 5,
        active: true,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP
      }
    ]
  },
  {
    id: "prod-serving-bowl",
    slug: "serving-bowl",
    title: "Serving Bowl",
    description: "A wide stoneware bowl for shared tables.",
    categoryId: "cat-ceramics",
    categorySlug: "ceramics",
    status: "active",
    seoTitle: null,
    seoDescription: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    images: [],
    variants: [
      {
        id: "var-serving-bowl-large",
        productId: "prod-serving-bowl",
        sku: "LM-BWL-L",
        title: "Large",
        options: { size: "Large" },
        priceMinor: 6800,
        currency: "USD",
        stockAvailable: 8,
        active: true,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP
      }
    ]
  },
  {
    id: "prod-linen-throw",
    slug: "linen-throw",
    title: "Linen Throw",
    description: "A stonewashed linen throw for cool evenings.",
    categoryId: "cat-textiles",
    categorySlug: "textiles",
    status: "active",
    seoTitle: null,
    seoDescription: null,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    images: [],
    variants: [
      {
        id: "var-linen-throw-natural",
        productId: "prod-linen-throw",
        sku: "LM-THR-NAT",
        title: "Natural",
        options: { color: "Natural" },
        priceMinor: 12400,
        currency: "USD",
        stockAvailable: 3,
        active: true,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP
      }
    ]
  }
];
