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

/**
 * Contract v2 discriminator (Codex ruling e090345b, 2026-12-24).
 * Fixed in core so v1 and v2 never mix:
 * - frozen v1 line-level schemas carry `contractVersion?: "contract-v1"` and reject `"contract-v2"`;
 * - v2 schemas require `contractVersion: "contract-v2"` and `allocationRuleVersion:
 *   "hamilton-largest-remainder-bigint"` plus core-generated per-line fields.
 * The two directions are inexpressible at compile time (literal types) and under `.strict()`
 * zod parsing. This does NOT alter frozen v1 runtime semantics for discount > 0.
 */
export const CONTRACT_VERSION_V1 = "contract-v1" as const;
export const CONTRACT_VERSION_V2 = "contract-v2" as const;
export const DISCOUNT_ALLOCATION_RULE_V2 = "hamilton-largest-remainder-bigint" as const;
export const ContractVersionV1Schema = z.literal(CONTRACT_VERSION_V1).optional();
export const ContractVersionV2Schema = z.literal(CONTRACT_VERSION_V2);
export const DiscountAllocationRuleV2Schema = z.literal(DISCOUNT_ALLOCATION_RULE_V2);
export type ContractVersionV1 = z.infer<typeof ContractVersionV1Schema>;
export type ContractVersionV2 = z.infer<typeof ContractVersionV2Schema>;
export type DiscountAllocationRuleV2 = z.infer<typeof DiscountAllocationRuleV2Schema>;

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
    contractVersion: ContractVersionV1Schema,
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

/** Input to the frozen v1 external tax estimate port; core fixes the monetary base. */
export const TaxEstimateRequestSchema = z
  .object({
    contractVersion: ContractVersionV1Schema,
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

/**
 * One frozen line of contract v2 discount allocation; all amounts are USD minor units (cents).
 * `netLineSubtotal` = `lineSubtotalMinor - discountAllocatedMinor`, produced only by core's
 * single Hamilton allocator (server/discount-allocation.ts); never assembled by callers.
 */
export const DiscountAllocatedLineV2Schema = z
  .object({
    lineIndex: z.number().int().nonnegative(),
    variantId: OpaqueIdSchema,
    lineSubtotalMinor: AmountMinorSchema,
    discountAllocatedMinor: AmountMinorSchema,
    netLineSubtotal: AmountMinorSchema,
    participating: z.boolean(),
    allocationRuleVersion: DiscountAllocationRuleV2Schema
  })
  .strict()
  .superRefine((line, ctx) => {
    if (line.discountAllocatedMinor > line.lineSubtotalMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountAllocatedMinor"],
        message: "discountAllocatedMinor must not exceed lineSubtotalMinor"
      });
    }
    if (line.netLineSubtotal !== line.lineSubtotalMinor - line.discountAllocatedMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netLineSubtotal"],
        message: "netLineSubtotal must equal lineSubtotalMinor - discountAllocatedMinor"
      });
    }
    if (!line.participating && line.discountAllocatedMinor !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["participating"],
        message: "non-participating lines must have discountAllocatedMinor = 0"
      });
    }
  });
export type DiscountAllocatedLineV2 = z.infer<typeof DiscountAllocatedLineV2Schema>;

/**
 * Contract v2 tax estimate request: carries the same core-generated per-line allocation that
 * feeds OrderItem.discountAllocatedMinor and Checkout line items. `DiscountAllocatedLineV2Schema`
 * carries `allocationRuleVersion`, so v2 requests are rejectable by the frozen v1 schema.
 */
export const TaxEstimateRequestV2Schema = z
  .object({
    contractVersion: ContractVersionV2Schema,
    allocationRuleVersion: DiscountAllocationRuleV2Schema,
    currency: SettlementCurrencySchema,
    destination: ShippingDestinationSchema,
    lines: z.array(DiscountAllocatedLineV2Schema).min(1),
    subtotalMinor: AmountMinorSchema,
    discountMinor: AmountMinorSchema,
    shippingMinor: AmountMinorSchema,
    pricingConfigVersion: z.string().min(1).max(64)
  })
  .strict()
  .superRefine((req, ctx) => {
    let subtotal = 0;
    let allocated = 0;
    let net = 0;
    req.lines.forEach((line, index) => {
      subtotal += line.lineSubtotalMinor;
      allocated += line.discountAllocatedMinor;
      net += line.netLineSubtotal;
      if (line.lineIndex !== index) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lines", index, "lineIndex"],
          message: "lineIndex must match the original line order"
        });
      }
    });
    if (subtotal !== req.subtotalMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["subtotalMinor"],
        message: "sum(lineSubtotalMinor) must equal subtotalMinor"
      });
    }
    if (allocated !== req.discountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountMinor"],
        message: "sum(discountAllocatedMinor) must equal discountMinor"
      });
    }
    if (req.discountMinor > req.subtotalMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountMinor"],
        message: "discountMinor must not exceed merchandise subtotalMinor"
      });
    }
    if (net !== req.subtotalMinor - req.discountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lines"],
        message: "sum(netLineSubtotal) must equal subtotalMinor - discountMinor"
      });
    }
    const variantIds = req.lines.map((line) => line.variantId);
    if (new Set(variantIds).size !== variantIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lines"],
        message: "variantId must be unique within a tax estimate request"
      });
    }
  });
export type TaxEstimateRequestV2 = z.infer<typeof TaxEstimateRequestV2Schema>;

/** Core-generated Checkout line item DTO for W3 mapping after Codex freezes contract v2. */
export const CheckoutLineItemV2Schema = z
  .object({
    contractVersion: ContractVersionV2Schema,
    allocationRuleVersion: DiscountAllocationRuleV2Schema,
    lineIndex: z.number().int().nonnegative(),
    variantId: OpaqueIdSchema,
    lineSubtotal: MoneySchema,
    discountAllocatedMinor: AmountMinorSchema,
    netLineSubtotal: AmountMinorSchema
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.discountAllocatedMinor > item.lineSubtotal.amountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountAllocatedMinor"],
        message: "discountAllocatedMinor must not exceed lineSubtotal.amountMinor"
      });
    }
    if (item.netLineSubtotal !== item.lineSubtotal.amountMinor - item.discountAllocatedMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netLineSubtotal"],
        message: "netLineSubtotal must equal lineSubtotal.amountMinor - discountAllocatedMinor"
      });
    }
  });
export type CheckoutLineItemV2 = z.infer<typeof CheckoutLineItemV2Schema>;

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
  /** Optional v2 endpoint for W3 after Codex freezes contract v2; v1 implementations stay valid. */
  estimateTaxV2?(request: TaxEstimateRequestV2): Promise<TaxEstimateResult>;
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
