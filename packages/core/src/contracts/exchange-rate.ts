import { z } from "zod";
import {
  ExchangeQuoteCurrencySchema,
  ExchangeRateStringSchema,
  IsoUtcSchema,
  OpaqueIdSchema,
  SettlementCurrencySchema
} from "./common.js";

/**
 * Multi-currency display-only exchange rate contracts (ADR §5.2, §5.6.2).
 * USD is the only settlement currency; EUR/GBP may only appear in DisplayMoney.
 */

export const ExchangeRateSchema = z
  .object({
    id: OpaqueIdSchema,
    baseCurrency: SettlementCurrencySchema,
    quoteCurrency: ExchangeQuoteCurrencySchema,
    /** Fixed-point decimal string: 1 USD = rate * quote currency. No binary floats. */
    rate: ExchangeRateStringSchema,
    source: z.string().min(1).max(200),
    effectiveFrom: IsoUtcSchema,
    effectiveTo: IsoUtcSchema.nullable(),
    version: z.string().min(1).max(64),
    enabled: z.boolean(),
    updatedBy: OpaqueIdSchema.optional(),
    updatedAt: IsoUtcSchema
  })
  .strict()
  .refine((r) => r.effectiveTo === null || r.effectiveFrom < r.effectiveTo, {
    message: "effectiveFrom must precede effectiveTo"
  });
export type ExchangeRate = z.infer<typeof ExchangeRateSchema>;

export const AdminUpsertExchangeRateInputSchema = z
  .object({
    quoteCurrency: ExchangeQuoteCurrencySchema,
    rate: ExchangeRateStringSchema,
    source: z.string().min(1).max(200),
    effectiveFrom: IsoUtcSchema,
    effectiveTo: IsoUtcSchema.nullable().optional(),
    version: z.string().min(1).max(64),
    enabled: z.boolean().default(true)
  })
  .strict()
  .refine(
    (r) => r.effectiveTo === undefined || r.effectiveTo === null || r.effectiveFrom < r.effectiveTo,
    {
      message: "effectiveFrom must precede effectiveTo"
    }
  );
export type AdminUpsertExchangeRateInput = z.infer<typeof AdminUpsertExchangeRateInputSchema>;

/**
 * Exchange-rate PATCH DTO. effectiveTo alone cannot be validated against the persisted
 * effectiveFrom; call sites MUST execute assertMergedEffectiveInterval (from
 * @lumora/core/server) with the existing record, mapping failures to VALIDATION_ERROR.
 */
export const AdminUpdateExchangeRateInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    effectiveTo: IsoUtcSchema.nullable().optional(),
    source: z.string().min(1).max(200).optional()
  })
  .strict();
export type AdminUpdateExchangeRateInput = z.infer<typeof AdminUpdateExchangeRateInputSchema>;

/** Display-only currency selection accepted in read/view requests; never in write amounts. */
export const DisplayCurrencyQuerySchema = z
  .object({
    displayCurrency: z.enum(["USD", "EUR", "GBP"]).optional()
  })
  .strict();
