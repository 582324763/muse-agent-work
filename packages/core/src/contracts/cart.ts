import { z } from "zod";
import {
  DisplayMoneySchema,
  IsoUtcSchema,
  MoneySchema,
  PositiveQuantitySchema,
  SettlementCurrencySchema
} from "./common.js";
import { TaxModeSchema } from "./pricing.js";

/** Cart & quote contracts (ADR §5.2, §5.4). All returned amounts are recomputed server-side. */

export const CartItemSchema = z
  .object({
    variantId: z.string().min(1).max(64),
    productId: z.string().min(1).max(64),
    sku: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    unitPrice: MoneySchema,
    displayUnitPrice: DisplayMoneySchema.optional(),
    quantity: PositiveQuantitySchema,
    lineSubtotal: MoneySchema
  })
  .strict();
export type CartItem = z.infer<typeof CartItemSchema>;

export const FreeShippingProgressSchema = z
  .object({
    thresholdMinor: z.number().int().nonnegative(),
    remainingMinor: z.number().int().nonnegative(),
    qualified: z.boolean()
  })
  .strict();
export type FreeShippingProgress = z.infer<typeof FreeShippingProgressSchema>;

export const CartQuoteSchema = z
  .object({
    currency: SettlementCurrencySchema,
    lines: z.array(CartItemSchema),
    subtotal: MoneySchema,
    discountTotal: MoneySchema,
    shippingTotal: MoneySchema,
    taxTotal: MoneySchema,
    grandTotal: MoneySchema,
    freeShippingProgress: FreeShippingProgressSchema.optional(),
    taxMode: TaxModeSchema,
    pricingConfigVersion: z.string().min(1).max(64),
    display: z
      .object({
        currency: z.enum(["USD", "EUR", "GBP"]),
        rateVersion: z.string().min(1).max(64),
        subtotal: DisplayMoneySchema,
        discountTotal: DisplayMoneySchema,
        shippingTotal: DisplayMoneySchema,
        taxTotal: DisplayMoneySchema,
        grandTotal: DisplayMoneySchema
      })
      .strict()
      .optional(),
    expiresAt: IsoUtcSchema.optional()
  })
  .strict()
  .refine(
    (q) =>
      q.subtotal.amountMinor +
        q.shippingTotal.amountMinor +
        q.taxTotal.amountMinor -
        q.discountTotal.amountMinor ===
        q.grandTotal.amountMinor && q.grandTotal.amountMinor >= 0,
    { message: "Quote formula: subtotal + shipping + tax - discount = total, total >= 0" }
  );
export type CartQuote = z.infer<typeof CartQuoteSchema>;

export const CartSchema = z
  .object({
    id: z.string().min(1).max(64),
    items: z.array(CartItemSchema),
    quote: CartQuoteSchema,
    couponCode: z.string().min(1).max(64).optional(),
    expiresAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict();
export type Cart = z.infer<typeof CartSchema>;

/** Write inputs: strictly variantId + quantity only (ADR §5.1, §5.7.5). */
export const AddCartItemInputSchema = z
  .object({
    variantId: z.string().min(1).max(64),
    quantity: PositiveQuantitySchema
  })
  .strict();
export type AddCartItemInput = z.infer<typeof AddCartItemInputSchema>;

export const UpdateCartItemInputSchema = z
  .object({
    quantity: PositiveQuantitySchema
  })
  .strict();
export type UpdateCartItemInput = z.infer<typeof UpdateCartItemInputSchema>;
