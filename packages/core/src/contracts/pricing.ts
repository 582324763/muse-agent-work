import { z } from "zod";
import {
  AmountMinorSchema,
  BasisPointsSchema,
  CountryCodeSchema,
  IsoUtcSchema,
  type IsoUtc,
  MoneySchema,
  NonNegativeIntSchema,
  OpaqueIdSchema,
  SettlementCurrencySchema,
  USStateCodeSchema
} from "./common.js";

/**
 * Pricing, shipping & tax configuration contracts (ADR §5.2, §5.4, §5.6.1, C-04).
 * W2 defines schemas, deterministic pure rules, single rounding and the TaxEstimateProvider port;
 * W3 implements the Stripe Tax adapter in packages/integrations; W4 builds admin config UI.
 */

export const TaxModeSchema = z.enum(["manual", "stripe_tax"]);
export type TaxMode = z.infer<typeof TaxModeSchema>;

/** T005-fixed thresholds/bases (ADR §5.6.1); configurable values live in versioned config tables. */
export const FREE_SHIPPING_BASIS = "post_discount_merchandise_subtotal" as const;
export const TAX_BASE_GOODS_BASIS = "post_discount_merchandise_subtotal" as const;

const ShippingZoneBaseSchema = z
  .object({
    id: OpaqueIdSchema,
    name: z.string().min(1).max(120),
    countries: z.array(CountryCodeSchema).min(1),
    subdivisions: z.array(USStateCodeSchema).optional(),
    postalPrefixes: z.array(z.string().regex(/^[A-Za-z0-9-]{1,12}$/)).optional(),
    priority: NonNegativeIntSchema,
    enabled: z.boolean(),
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema,
    effectiveTo: IsoUtcSchema.nullable(),
    updatedBy: OpaqueIdSchema.optional(),
    updatedAt: IsoUtcSchema
  })
  .strict();

export const ShippingZoneSchema = ShippingZoneBaseSchema.refine(
  (z_) => z_.effectiveTo === null || z_.effectiveFrom < z_.effectiveTo,
  { message: "effectiveFrom must precede effectiveTo" }
);
export type ShippingZone = z.infer<typeof ShippingZoneSchema>;

export const FreeShippingThresholdSchema = z
  .object({
    thresholdMinor: AmountMinorSchema,
    basis: z.literal(FREE_SHIPPING_BASIS)
  })
  .strict();
export type FreeShippingThreshold = z.infer<typeof FreeShippingThresholdSchema>;

const ShippingRuleBaseSchema = z
  .object({
    id: OpaqueIdSchema,
    zoneId: OpaqueIdSchema,
    code: z.string().min(1).max(64),
    name: z.string().min(1).max(120),
    fixedRateMinor: AmountMinorSchema,
    freeShippingThresholdMinor: AmountMinorSchema.nullable(),
    enabled: z.boolean(),
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema,
    effectiveTo: IsoUtcSchema.nullable(),
    updatedBy: OpaqueIdSchema.optional(),
    updatedAt: IsoUtcSchema
  })
  .strict();

export const ShippingRuleSchema = ShippingRuleBaseSchema.refine(
  (r) => r.effectiveTo === null || r.effectiveFrom < r.effectiveTo,
  { message: "effectiveFrom must precede effectiveTo" }
);
export type ShippingRule = z.infer<typeof ShippingRuleSchema>;

export const TaxSettingsSchema = z
  .object({
    id: OpaqueIdSchema,
    mode: TaxModeSchema,
    enabled: z.boolean(),
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema,
    updatedBy: OpaqueIdSchema.optional(),
    updatedAt: IsoUtcSchema
  })
  .strict();
export type TaxSettings = z.infer<typeof TaxSettingsSchema>;

const TaxRateRuleBaseSchema = z
  .object({
    id: OpaqueIdSchema,
    country: CountryCodeSchema,
    state: USStateCodeSchema.optional(),
    postalPrefixes: z.array(z.string().regex(/^[A-Za-z0-9-]{1,12}$/)).optional(),
    rateBp: BasisPointsSchema,
    appliesToGoods: z.boolean(),
    appliesToShipping: z.boolean(),
    enabled: z.boolean(),
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema,
    effectiveTo: IsoUtcSchema.nullable(),
    updatedBy: OpaqueIdSchema.optional(),
    updatedAt: IsoUtcSchema
  })
  .strict();

export const TaxRateRuleSchema = TaxRateRuleBaseSchema.refine(
  (r) => r.effectiveTo === null || r.effectiveFrom < r.effectiveTo,
  { message: "effectiveFrom must precede effectiveTo" }
);
export type TaxRateRule = z.infer<typeof TaxRateRuleSchema>;

/** Immutable bundle of configuration versions used for one quote/order snapshot. */
export const PricingConfigVersionSchema = z
  .object({
    version: z.string().min(1).max(64),
    shippingZoneId: OpaqueIdSchema,
    shippingZoneVersion: z.string().min(1).max(64),
    shippingRuleId: OpaqueIdSchema,
    shippingRuleVersion: z.string().min(1).max(64),
    taxSettingsId: OpaqueIdSchema,
    taxSettingsVersion: z.string().min(1).max(64),
    taxMode: TaxModeSchema,
    taxRuleId: OpaqueIdSchema.nullable(),
    taxRuleVersion: z.string().min(1).max(64).nullable(),
    createdAt: IsoUtcSchema
  })
  .strict();
export type PricingConfigVersion = z.infer<typeof PricingConfigVersionSchema>;

export const ShippingDestinationSchema = z
  .object({
    country: CountryCodeSchema,
    state: USStateCodeSchema,
    postalCode: z.string().regex(/^\d{5}(?:-\d{4})?$/)
  })
  .strict();
export type ShippingDestination = z.infer<typeof ShippingDestinationSchema>;

export const ShippingOptionSchema = z
  .object({
    code: z.string().min(1).max(64),
    label: z.string().min(1).max(120),
    price: MoneySchema,
    zoneId: OpaqueIdSchema,
    ruleId: OpaqueIdSchema,
    ruleVersion: z.string().min(1).max(64),
    freeShippingThresholdMinor: AmountMinorSchema.nullable(),
    configVersion: z.string().min(1).max(64)
  })
  .strict();
export type ShippingOption = z.infer<typeof ShippingOptionSchema>;

export const TaxQuoteSchema = z
  .object({
    currency: SettlementCurrencySchema,
    taxMode: TaxModeSchema,
    taxBaseMinor: AmountMinorSchema,
    taxAmountMinor: AmountMinorSchema,
    taxRuleId: OpaqueIdSchema.nullable(),
    taxRateBp: BasisPointsSchema.nullable(),
    /** Required for stripe_tax mode; null in manual mode. */
    taxCalculationRef: z.string().min(1).max(200).nullable(),
    configVersion: z.string().min(1).max(64)
  })
  .strict()
  .refine(
    (t) =>
      t.taxMode === "stripe_tax" ? t.taxCalculationRef !== null : t.taxCalculationRef === null,
    {
      message:
        "manual mode forbids taxCalculationRef; stripe_tax mode requires a taxCalculationRef frozen before Checkout Session creation"
    }
  );
export type TaxQuote = z.infer<typeof TaxQuoteSchema>;

export const QuoteLineSchema = z
  .object({
    variantId: OpaqueIdSchema,
    quantity: z.number().int().positive(),
    unitPrice: MoneySchema,
    lineSubtotal: MoneySchema
  })
  .strict();
export type QuoteLine = z.infer<typeof QuoteLineSchema>;

/** Server-authoritative, immutable-once-frozen quote; never derived from client input. */
export const PriceQuoteSchema = z
  .object({
    quoteId: OpaqueIdSchema,
    currency: SettlementCurrencySchema,
    lines: z.array(QuoteLineSchema).min(1),
    subtotal: MoneySchema,
    discountTotal: MoneySchema,
    shippingTotal: MoneySchema,
    taxTotal: MoneySchema,
    total: MoneySchema,
    shippingOption: ShippingOptionSchema,
    taxQuote: TaxQuoteSchema,
    pricingConfigVersion: PricingConfigVersionSchema,
    createdAt: IsoUtcSchema,
    expiresAt: IsoUtcSchema
  })
  .strict()
  .refine(
    (q) =>
      q.subtotal.amountMinor +
        q.shippingTotal.amountMinor +
        q.taxTotal.amountMinor -
        q.discountTotal.amountMinor ===
        q.total.amountMinor &&
      q.total.amountMinor >= 0 &&
      q.taxTotal.amountMinor === q.taxQuote.taxAmountMinor &&
      q.shippingTotal.amountMinor === q.shippingOption.price.amountMinor,
    {
      message:
        "subtotal + shipping + tax - discount = total, with consistent shipping/tax sub-quotes"
    }
  )
  .superRefine((q, ctx) => {
    if (q.taxQuote.taxMode !== q.pricingConfigVersion.taxMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["taxQuote", "taxMode"],
        message: "taxQuote.taxMode must match pricingConfigVersion.taxMode"
      });
    }
  });
export type PriceQuote = z.infer<typeof PriceQuoteSchema>;

/** Input to the external tax estimate port; core fixes the monetary base. */
export const TaxEstimateRequestSchema = z
  .object({
    currency: SettlementCurrencySchema,
    destination: ShippingDestinationSchema,
    lines: z.array(QuoteLineSchema).min(1),
    subtotalMinor: AmountMinorSchema,
    discountMinor: AmountMinorSchema,
    shippingMinor: AmountMinorSchema,
    pricingConfigVersion: z.string().min(1).max(64)
  })
  .strict();
export type TaxEstimateRequest = z.infer<typeof TaxEstimateRequestSchema>;

/** Output of the external tax estimate port; core validates USD + formula before freezing. */
export const TaxEstimateResultSchema = z
  .object({
    currency: SettlementCurrencySchema,
    taxAmountMinor: AmountMinorSchema,
    taxBaseMinor: AmountMinorSchema,
    taxCalculationRef: z.string().min(1).max(200)
  })
  .strict();
export type TaxEstimateResult = z.infer<typeof TaxEstimateResultSchema>;

/** Port owned by W2 core; implemented by W3 in packages/integrations (T303). */
export interface TaxEstimateProvider {
  estimateTax(request: TaxEstimateRequest): Promise<TaxEstimateResult>;
}

/** Shared effective-interval invariant lost by `.partial().extend()` on versioned config inputs. */
function assertEffectiveInterval(
  v: { effectiveFrom: IsoUtc; effectiveTo?: IsoUtc | null },
  ctx: z.RefinementCtx
): void {
  if (v.effectiveTo !== undefined && v.effectiveTo !== null && !(v.effectiveFrom < v.effectiveTo)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "effectiveFrom must precede effectiveTo"
    });
  }
}

/** Admin configuration write schemas (routes implemented by W4, services by W2). */
export const AdminUpsertShippingZoneInputSchema = ShippingZoneBaseSchema.omit({
  id: true,
  updatedBy: true,
  updatedAt: true
})
  .partial()
  .extend({
    name: z.string().min(1).max(120),
    countries: z.array(CountryCodeSchema).min(1),
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema
  })
  .strict()
  .superRefine(assertEffectiveInterval);

export const AdminUpsertShippingRuleInputSchema = ShippingRuleBaseSchema.omit({
  id: true,
  updatedBy: true,
  updatedAt: true
})
  .partial()
  .extend({
    zoneId: OpaqueIdSchema,
    code: z.string().min(1).max(64),
    fixedRateMinor: AmountMinorSchema,
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema
  })
  .strict()
  .superRefine(assertEffectiveInterval);

export const AdminUpdateTaxSettingsInputSchema = z
  .object({
    mode: TaxModeSchema,
    version: z.string().min(1).max(64),
    enabled: z.boolean().default(true)
  })
  .strict();

export const AdminUpsertTaxRateRuleInputSchema = TaxRateRuleBaseSchema.omit({
  id: true,
  updatedBy: true,
  updatedAt: true
})
  .partial()
  .extend({
    country: CountryCodeSchema,
    rateBp: BasisPointsSchema,
    version: z.string().min(1).max(64),
    effectiveFrom: IsoUtcSchema
  })
  .strict()
  .superRefine(assertEffectiveInterval);

export type AdminUpsertShippingZoneInput = z.infer<typeof AdminUpsertShippingZoneInputSchema>;
export type AdminUpsertShippingRuleInput = z.infer<typeof AdminUpsertShippingRuleInputSchema>;
export type AdminUpdateTaxSettingsInput = z.infer<typeof AdminUpdateTaxSettingsInputSchema>;
export type AdminUpsertTaxRateRuleInput = z.infer<typeof AdminUpsertTaxRateRuleInputSchema>;
