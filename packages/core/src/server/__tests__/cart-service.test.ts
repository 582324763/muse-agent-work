import { describe, expect, it } from "vitest";
import { CartSchema, httpStatusForErrorCode } from "../../contracts/index.js";
import { CartService } from "../domain/cart-service.js";
import { DomainError } from "../domain/errors.js";
import {
  InMemoryCartRepository,
  InMemoryCatalogRepository,
  type CartRepository,
  type CatalogProductRecord,
  type CatalogVariantRecord
} from "../domain/repositories.js";

const T0 = "2026-12-01T00:00:00.000Z";
const CATEGORY_ID = "10000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "20000000-0000-4000-8000-000000000001";
const VARIANT_ID = "30000000-0000-4000-8000-000000000001";
const INACTIVE_VARIANT_ID = "30000000-0000-4000-8000-000000000002";
const ARCHIVED_VARIANT_ID = "30000000-0000-4000-8000-000000000003";

const ACTIVE_VARIANT: CatalogVariantRecord = {
  id: VARIANT_ID,
  productId: PRODUCT_ID,
  sku: "LUM-TEST-001",
  title: "Test Candle",
  options: { size: "200g" },
  priceMinor: 2400,
  currency: "USD",
  stockAvailable: 5,
  active: true,
  createdAt: T0,
  updatedAt: T0
};

function catalog(): CatalogProductRecord[] {
  return [
    {
      id: PRODUCT_ID,
      slug: "test-candle",
      title: "Test Candle",
      description: "Synthetic test catalog item",
      categoryId: CATEGORY_ID,
      categorySlug: "scents",
      status: "active",
      seoTitle: null,
      seoDescription: null,
      createdAt: T0,
      updatedAt: T0,
      images: [],
      variants: [
        { ...ACTIVE_VARIANT },
        { ...ACTIVE_VARIANT, id: INACTIVE_VARIANT_ID, active: false }
      ]
    },
    {
      id: "20000000-0000-4000-8000-000000000002",
      slug: "archived-candle",
      title: "Archived Candle",
      description: "",
      categoryId: CATEGORY_ID,
      categorySlug: "scents",
      status: "archived",
      seoTitle: null,
      seoDescription: null,
      createdAt: T0,
      updatedAt: T0,
      images: [],
      variants: [
        {
          ...ACTIVE_VARIANT,
          id: ARCHIVED_VARIANT_ID,
          productId: "20000000-0000-4000-8000-000000000002"
        }
      ]
    }
  ];
}

const TOKEN_HASH = "a".repeat(64);

function setup() {
  const catalogRepo = new InMemoryCatalogRepository(catalog());
  const cartRepo = new InMemoryCartRepository();
  return { catalogRepo, cartRepo, service: new CartService(catalogRepo, cartRepo) };
}

async function expectDomainError(promise: Promise<unknown>, code: string, status: number) {
  await expect(promise).rejects.toBeInstanceOf(DomainError);
  try {
    await promise;
  } catch (error) {
    expect((error as DomainError).code).toBe(code);
    expect((error as DomainError).status).toBe(status);
    expect(httpStatusForErrorCode((error as DomainError).code)).toBe(status);
  }
}

describe("CartService", () => {
  it("adds items and recomputes integer USD subtotal with zero shipping/tax", async () => {
    const { service, catalogRepo } = setup();
    const cart = await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 2 });
    expect(CartSchema.safeParse(cart).success).toBe(true);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({
      variantId: VARIANT_ID,
      productId: PRODUCT_ID,
      sku: "LUM-TEST-001",
      quantity: 2,
      unitPrice: { amountMinor: 2400, currency: "USD" },
      lineSubtotal: { amountMinor: 4800, currency: "USD" }
    });
    expect(cart.quote.subtotal.amountMinor).toBe(4800);
    expect(cart.quote.grandTotal.amountMinor).toBe(4800);
    expect(cart.quote.discountTotal.amountMinor).toBe(0);
    expect(cart.quote.shippingTotal.amountMinor).toBe(0);
    expect(cart.quote.taxTotal.amountMinor).toBe(0);
    expect(cart.quote.taxMode).toBe("manual");
    expect(cart.quote.display?.currency).toBe("USD");
    expect(cart.quote.display?.subtotal.amountMinor).toBe(4800);
    expect(cart.items[0]?.displayUnitPrice?.displayOnly).toBe(true);
    // No inventory reservation or deduction.
    const lookup = await catalogRepo.findVariantById(VARIANT_ID);
    expect(lookup?.variant.stockAvailable).toBe(5);
  });

  it("recomputes from current server-side catalog prices, never client input", async () => {
    const { cartRepo } = setup();
    const initial = new CartService(new InMemoryCatalogRepository(catalog()), cartRepo);
    await initial.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 2 });

    const repriced = catalog();
    repriced[0]!.variants[0]!.priceMinor = 3150;
    const service = new CartService(new InMemoryCatalogRepository(repriced), cartRepo);
    const cart = await service.getCart(TOKEN_HASH);
    expect(cart.items[0]?.unitPrice.amountMinor).toBe(3150);
    expect(cart.items[0]?.lineSubtotal.amountMinor).toBe(6300);
    expect(cart.quote.subtotal.amountMinor).toBe(6300);
    expect(cart.quote.grandTotal.amountMinor).toBe(6300);
  });

  it("accumulates quantities and enforces stock display cap and max quantity", async () => {
    const { service } = setup();
    const cart = await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 3 });
    expect(cart.items[0]?.quantity).toBe(3);
    await expectDomainError(
      service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 3 }),
      "INSUFFICIENT_STOCK",
      409
    );
    await expectDomainError(
      service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 99 }),
      "VALIDATION_ERROR",
      422
    );
  });

  it("rejects unknown, inactive and archived variants with contract error codes", async () => {
    const { service } = setup();
    await expectDomainError(
      service.addItem(TOKEN_HASH, { variantId: "missing-variant", quantity: 1 }),
      "VARIANT_NOT_FOUND",
      404
    );
    await expectDomainError(
      service.addItem(TOKEN_HASH, { variantId: INACTIVE_VARIANT_ID, quantity: 1 }),
      "PRODUCT_UNAVAILABLE",
      422
    );
    await expectDomainError(
      service.addItem(TOKEN_HASH, { variantId: ARCHIVED_VARIANT_ID, quantity: 1 }),
      "PRODUCT_UNAVAILABLE",
      422
    );
  });

  it("rejects invalid quantities and client-supplied prices via zod", async () => {
    const { service } = setup();
    for (const input of [
      { variantId: VARIANT_ID, quantity: 0 },
      { variantId: VARIANT_ID, quantity: 100 },
      { variantId: VARIANT_ID, quantity: 1.5 },
      { variantId: VARIANT_ID, quantity: "2" },
      { variantId: VARIANT_ID, quantity: 1, unitPrice: 100 },
      { variantId: VARIANT_ID, quantity: 1, currency: "USD" }
    ]) {
      await expectDomainError(service.addItem(TOKEN_HASH, input), "VALIDATION_ERROR", 422);
    }
  });

  it("updates quantity, removes items and clears the cart with full recomputation", async () => {
    const { service } = setup();
    await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 2 });
    const updated = await service.updateItem(TOKEN_HASH, VARIANT_ID, { quantity: 4 });
    expect(updated.items[0]?.quantity).toBe(4);
    expect(updated.quote.subtotal.amountMinor).toBe(9600);
    await expectDomainError(
      service.updateItem(TOKEN_HASH, VARIANT_ID, { quantity: 6 }),
      "INSUFFICIENT_STOCK",
      409
    );
    const removed = await service.removeItem(TOKEN_HASH, VARIANT_ID);
    expect(removed.items).toEqual([]);
    expect(removed.quote.subtotal.amountMinor).toBe(0);
    expect(CartSchema.safeParse(removed).success).toBe(true);
    await expectDomainError(service.removeItem(TOKEN_HASH, VARIANT_ID), "CART_ITEM_NOT_FOUND", 404);
    await expectDomainError(
      service.updateItem(TOKEN_HASH, VARIANT_ID, { quantity: 1 }),
      "CART_ITEM_NOT_FOUND",
      404
    );
    await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 1 });
    const cleared = await service.clear(TOKEN_HASH);
    expect(cleared.items).toEqual([]);
    expect(cleared.quote.grandTotal.amountMinor).toBe(0);
  });

  it("returns an empty cart for unknown or expired tokens", async () => {
    let now = new Date("2026-12-01T00:00:00.000Z");
    const cartRepo = new InMemoryCartRepository(() => now);
    const service = new CartService(new InMemoryCatalogRepository(catalog()), cartRepo, () => now);

    const unknown = await service.getCart("b".repeat(64));
    expect(unknown.items).toEqual([]);
    expect(unknown.quote.grandTotal).toEqual({ amountMinor: 0, currency: "USD" });
    expect(CartSchema.safeParse(unknown).success).toBe(true);

    await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 1 });
    now = new Date(now.getTime() + 86_400_001);
    const expired = await service.getCart(TOKEN_HASH);
    expect(expired.items).toEqual([]);
    expect(expired.quote.subtotal.amountMinor).toBe(0);
    expect(CartSchema.safeParse(expired).success).toBe(true);
  });
});

describe("CartService atomic repository port", () => {
  function setupAtomic() {
    const cartRepo = new InMemoryCartRepository();
    const withCartTransaction = cartRepo.withCartTransaction.bind(cartRepo);
    const calls: string[] = [];
    const atomicRepo: CartRepository = {
      getOrCreate: (hash) => cartRepo.getOrCreate(hash),
      save: (hash, cart) => cartRepo.save(hash, cart),
      clear: (hash) => cartRepo.clear(hash),
      withCartTransaction: async (hash, work) => {
        calls.push("withCartTransaction");
        return withCartTransaction(hash, work);
      }
    };
    return {
      calls,
      service: new CartService(new InMemoryCatalogRepository(catalog()), atomicRepo)
    };
  }

  it("uses the atomic read-modify-write port for add, update, remove and clear", async () => {
    const { service, calls } = setupAtomic();
    const added = await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 2 });
    expect(added.quote.subtotal.amountMinor).toBe(4800);
    const updated = await service.updateItem(TOKEN_HASH, VARIANT_ID, { quantity: 4 });
    expect(updated.quote.subtotal.amountMinor).toBe(9600);
    const removed = await service.removeItem(TOKEN_HASH, VARIANT_ID);
    expect(removed.items).toEqual([]);
    await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 1 });
    const cleared = await service.clear(TOKEN_HASH);
    expect(cleared.items).toEqual([]);
    expect(calls).toEqual([
      "withCartTransaction",
      "withCartTransaction",
      "withCartTransaction",
      "withCartTransaction",
      "withCartTransaction"
    ]);
  });

  it("serializes concurrent atomic addItem calls without lost updates", async () => {
    const { service } = setupAtomic();
    await Promise.all(
      Array.from({ length: 5 }, () =>
        service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 1 })
      )
    );
    const cart = await service.getCart(TOKEN_HASH);
    expect(cart.items[0]?.quantity).toBe(5);
    expect(cart.quote.subtotal.amountMinor).toBe(12000);
  });

  it("preserves domain errors and leaves no partial writes when validation fails", async () => {
    const { service } = setupAtomic();
    await service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 2 });
    await expectDomainError(
      service.addItem(TOKEN_HASH, { variantId: VARIANT_ID, quantity: 4 }),
      "INSUFFICIENT_STOCK",
      409
    );
    await expectDomainError(
      service.updateItem(TOKEN_HASH, VARIANT_ID, { quantity: 9 }),
      "INSUFFICIENT_STOCK",
      409
    );
    expect((await service.getCart(TOKEN_HASH)).items[0]?.quantity).toBe(2);
  });
});
