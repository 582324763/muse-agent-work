import { z } from "zod";
import {
  DisplayCurrencyQuerySchema,
  OpaqueIdSchema,
  ProductListQuerySchema
} from "../../contracts/index.js";

/**
 * Soft-launch (v1.2) request schemas: strictly en-US/USD display, no FX or
 * currency switching. Derived from frozen contract schemas by narrowing only
 * displayCurrency to USD; all other fields keep contract semantics.
 */
export const EmptyQuerySchema = z.object({}).strict();

export const UsdOnlyQuerySchema = DisplayCurrencyQuerySchema.extend({
  displayCurrency: z.literal("USD").optional()
});

export const SoftLaunchProductListQuerySchema = ProductListQuerySchema.extend({
  displayCurrency: z.literal("USD").optional()
});

const SlugSchema = OpaqueIdSchema.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const ProductSlugParamSchema = z.object({ slug: SlugSchema }).strict();
export const CartVariantIdParamSchema = z.object({ variantId: OpaqueIdSchema }).strict();
