import {
  AddCartItemInputSchema,
  OpaqueIdSchema,
  UpdateCartItemInputSchema,
  type Cart,
  type CartItem,
  type CartQuote,
  type Money
} from "../../contracts/index.js";
import { DomainError, parseWithDomainError } from "./errors.js";
import {
  multiplyMinor,
  SOFT_LAUNCH_CURRENCY,
  SOFT_LAUNCH_DISPLAY_RATE_VERSION,
  usdDisplayMoney
} from "./money.js";
import {
  CART_TTL_MS,
  type CartRepository,
  type CatalogRepository,
  type StoredCart
} from "./repositories.js";

/** Matches PositiveQuantitySchema.max(99) in @lumora/core/contracts. */
const MAX_CART_QUANTITY = 99;
/** Display-only marker: no shipping/tax/coupon computation in the v1.2 soft launch. */
const SOFT_LAUNCH_PRICING_CONFIG_VERSION = "soft-launch-catalog-only";

const ZERO_USD: Money = { amountMinor: 0, currency: SOFT_LAUNCH_CURRENCY };

/**
 * Cart domain service. All monetary values are recomputed from the catalog on
 * every read/mutation using integer minor units; client-supplied prices are never
 * accepted. No order creation, inventory reservation/deduction, tax, shipping,
 * coupon redemption or payment side effects.
 */
export class CartService {
  constructor(
    private readonly catalog: CatalogRepository,
    private readonly store: CartRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  async getCart(cartTokenHash: string): Promise<Cart> {
    return this.buildCart(await this.store.getOrCreate(cartTokenHash));
  }

  async addItem(cartTokenHash: string, input: unknown): Promise<Cart> {
    const parsed = parseWithDomainError(AddCartItemInputSchema, input);
    const lookup = await this.catalog.findVariantById(parsed.variantId);
    if (!lookup) {
      throw new DomainError("VARIANT_NOT_FOUND", {
        fieldErrors: { variantId: ["The selected variant was not found."] },
        fieldIssueCodes: { variantId: ["VARIANT_NOT_FOUND"] }
      });
    }
    assertSellableVariant(lookup.product.status, lookup.variant.active);

    return this.mutateCart(cartTokenHash, (stored) => {
      const existing = stored.items.find((item) => item.variantId === parsed.variantId);
      const nextQuantity = (existing?.quantity ?? 0) + parsed.quantity;
      if (nextQuantity > MAX_CART_QUANTITY) {
        throw new DomainError("VALIDATION_ERROR", {
          fieldErrors: { quantity: ["Cart item quantity cannot exceed 99."] },
          fieldIssueCodes: { quantity: ["VALIDATION_ERROR"] }
        });
      }
      if (nextQuantity > lookup.variant.stockAvailable) {
        throw new DomainError("INSUFFICIENT_STOCK", {
          fieldErrors: {
            quantity: [`Only ${lookup.variant.stockAvailable} available for this variant.`]
          },
          fieldIssueCodes: { quantity: ["INSUFFICIENT_STOCK"] }
        });
      }

      const items = existing
        ? stored.items.map((item) =>
            item.variantId === parsed.variantId ? { ...item, quantity: nextQuantity } : item
          )
        : [...stored.items, { variantId: parsed.variantId, quantity: parsed.quantity }];
      return { ...stored, items };
    });
  }

  async updateItem(cartTokenHash: string, variantId: string, input: unknown): Promise<Cart> {
    const parsedVariantId = parseWithDomainError(OpaqueIdSchema, variantId);
    const parsed = parseWithDomainError(UpdateCartItemInputSchema, input);
    // Read-only catalog prefetch outside the cart transaction avoids checking out
    // a second pool connection while holding the cart row lock.
    const lookup = await this.catalog.findVariantById(parsedVariantId);

    return this.mutateCart(cartTokenHash, (stored) => {
      if (!stored.items.some((item) => item.variantId === parsedVariantId)) {
        throw new DomainError("CART_ITEM_NOT_FOUND");
      }
      if (!lookup) throw new DomainError("CART_ITEM_NOT_FOUND");
      assertSellableVariant(lookup.product.status, lookup.variant.active);
      if (parsed.quantity > lookup.variant.stockAvailable) {
        throw new DomainError("INSUFFICIENT_STOCK", {
          fieldErrors: {
            quantity: [`Only ${lookup.variant.stockAvailable} available for this variant.`]
          },
          fieldIssueCodes: { quantity: ["INSUFFICIENT_STOCK"] }
        });
      }
      return {
        ...stored,
        items: stored.items.map((item) =>
          item.variantId === parsedVariantId ? { ...item, quantity: parsed.quantity } : item
        )
      };
    });
  }

  async removeItem(cartTokenHash: string, variantId: string): Promise<Cart> {
    const parsedVariantId = parseWithDomainError(OpaqueIdSchema, variantId);

    return this.mutateCart(cartTokenHash, (stored) => {
      if (!stored.items.some((item) => item.variantId === parsedVariantId)) {
        throw new DomainError("CART_ITEM_NOT_FOUND");
      }
      return {
        ...stored,
        items: stored.items.filter((item) => item.variantId !== parsedVariantId)
      };
    });
  }

  async clear(cartTokenHash: string): Promise<Cart> {
    if (this.store.withCartTransaction) {
      return this.mutateCart(cartTokenHash, (stored) => ({
        ...stored,
        items: [],
        expiresAt: new Date(this.now().getTime() + CART_TTL_MS).toISOString()
      }));
    }
    await this.store.clear(cartTokenHash);
    return this.buildCart(await this.store.getOrCreate(cartTokenHash));
  }

  /**
   * Runs `compute` against the current stored cart inside a single atomic
   * read-modify-write when the repository supports it, then recomputes the
   * contract Cart DTO from the catalog after commit/rollback.
   */
  private async mutateCart(
    cartTokenHash: string,
    compute: (current: StoredCart) => StoredCart
  ): Promise<Cart> {
    const stamp = (current: StoredCart): StoredCart => ({
      ...current,
      updatedAt: this.now().toISOString()
    });
    const updated = this.store.withCartTransaction
      ? await this.store.withCartTransaction(cartTokenHash, async (current) => {
          const next = stamp(compute(current));
          return { next, result: next };
        })
      : await (async () => {
          const current = await this.store.getOrCreate(cartTokenHash);
          const next = stamp(compute(current));
          await this.store.save(cartTokenHash, next);
          return next;
        })();
    return this.buildCart(updated);
  }

  private async buildCart(stored: StoredCart): Promise<Cart> {
    const lines: CartItem[] = [];
    for (const item of stored.items) {
      const lookup = await this.catalog.findVariantById(item.variantId);
      if (!lookup) continue;
      if (lookup.product.status !== "active" || !lookup.variant.active) continue;
      const variant = lookup.variant;
      lines.push({
        variantId: variant.id,
        productId: lookup.product.id,
        sku: variant.sku,
        title: variant.title,
        unitPrice: { amountMinor: variant.priceMinor, currency: SOFT_LAUNCH_CURRENCY },
        displayUnitPrice: usdDisplayMoney(variant.priceMinor),
        quantity: item.quantity,
        lineSubtotal: {
          amountMinor: multiplyMinor(variant.priceMinor, item.quantity),
          currency: SOFT_LAUNCH_CURRENCY
        }
      });
    }

    const subtotalMinor = sumMinor(lines.map((line) => line.lineSubtotal.amountMinor));
    const subtotal: Money = { amountMinor: subtotalMinor, currency: SOFT_LAUNCH_CURRENCY };
    const quote: CartQuote = {
      currency: SOFT_LAUNCH_CURRENCY,
      lines,
      subtotal,
      discountTotal: ZERO_USD,
      shippingTotal: ZERO_USD,
      taxTotal: ZERO_USD,
      grandTotal: subtotal,
      taxMode: "manual",
      pricingConfigVersion: SOFT_LAUNCH_PRICING_CONFIG_VERSION,
      display: {
        currency: SOFT_LAUNCH_CURRENCY,
        rateVersion: SOFT_LAUNCH_DISPLAY_RATE_VERSION,
        subtotal: usdDisplayMoney(subtotalMinor),
        discountTotal: usdDisplayMoney(0),
        shippingTotal: usdDisplayMoney(0),
        taxTotal: usdDisplayMoney(0),
        grandTotal: usdDisplayMoney(subtotalMinor)
      }
    };

    return {
      id: stored.id,
      items: lines,
      quote,
      expiresAt: stored.expiresAt,
      updatedAt: stored.updatedAt
    };
  }
}

function assertSellableVariant(productStatus: string, variantActive: boolean): void {
  if (productStatus !== "active" || !variantActive) {
    throw new DomainError("PRODUCT_UNAVAILABLE");
  }
}

function sumMinor(values: readonly number[]): number {
  const total = values.reduce((acc, value) => acc + BigInt(value), 0n);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new DomainError("BAD_REQUEST", { message: "Monetary value exceeds MAX_SAFE_INTEGER." });
  }
  return Number(total);
}
