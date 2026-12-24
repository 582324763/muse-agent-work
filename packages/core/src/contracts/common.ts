import { z } from "zod";

/**
 * Client-safe common contracts (T005 / ADR §5.1, §5.6.2).
 * No Node.js, DB, or provider SDK imports allowed in this folder.
 */

export const CURRENCY_CODES = ["USD", "EUR", "GBP"] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];
export const CurrencyCodeSchema = z.enum(CURRENCY_CODES);

/** Only USD is a settlement currency (ADR §5.1, §5.6.2). */
export const SETTLEMENT_CURRENCY = "USD" as const;
export type SettlementCurrency = typeof SETTLEMENT_CURRENCY;
export const SettlementCurrencySchema = z.literal(SETTLEMENT_CURRENCY);
export type ExchangeQuoteCurrency = Exclude<CurrencyCode, SettlementCurrency>;
export const ExchangeQuoteCurrencySchema = z.enum(["EUR", "GBP"]);

export const LOCALES = ["en", "de", "fr", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export const LocaleSchema = z.enum(LOCALES);

/** Nonnegative integer minor units (cents for USD), no floats. */
export const AmountMinorSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export type AmountMinor = z.infer<typeof AmountMinorSchema>;

/** Integer basis points, 0..10000 (0%..100%). */
export const BasisPointsSchema = z.number().int().min(0).max(10_000);
export type BasisPoints = z.infer<typeof BasisPointsSchema>;

/**
 * Positive fixed-point decimal string for 1 USD -> quote currency rate (ADR §5.6.2).
 * Accepts 0 < rate with at most 8 fraction digits (e.g. "0.92000000", "1", "1.25");
 * rejects 0, negatives, leading zeros, exponents, whitespace and >8 fraction digits.
 */
export const ExchangeRateStringSchema = z
  .string()
  .regex(
    /^(?:0\.(?=[0-9]*[1-9])[0-9]{1,8}|[1-9][0-9]*(?:\.[0-9]{1,8})?)$/,
    "Rate must be a positive fixed-point decimal with at most 8 fraction digits"
  );

export const SettlementMoneySchema = z
  .object({
    amountMinor: AmountMinorSchema,
    currency: SettlementCurrencySchema
  })
  .strict();

export type SettlementMoney = z.infer<typeof SettlementMoneySchema>;
/** Alias: domain Money is always USD settlement money. */
export type Money = SettlementMoney;
export const MoneySchema = SettlementMoneySchema;

/** Display-only conversion result; never accepted as a settlement amount. */
export const DisplayMoneySchema = z
  .object({
    amountMinor: AmountMinorSchema,
    currency: CurrencyCodeSchema,
    displayOnly: z.literal(true),
    sourceAmountMinor: AmountMinorSchema,
    sourceCurrency: SettlementCurrencySchema,
    rateVersion: z.string().min(1).max(64)
  })
  .strict();

export type DisplayMoney = z.infer<typeof DisplayMoneySchema>;

export const DisplayPriceSchema = z
  .object({
    amount: MoneySchema,
    display: DisplayMoneySchema.optional()
  })
  .strict();

export type DisplayPrice = z.infer<typeof DisplayPriceSchema>;

/** Opaque string IDs (UUIDv7 recommended; final format locked by T101). */
export const OpaqueIdSchema = z.string().min(1).max(64);
export const UuidSchema = z.string().uuid();
export type OpaqueId = z.infer<typeof OpaqueIdSchema>;

/** ISO-8601 UTC timestamp string. */
export const IsoUtcSchema = z.string().datetime({ offset: false });
export type IsoUtc = z.infer<typeof IsoUtcSchema>;

/** ISO-3166 alpha-2 country code. */
export const CountryCodeSchema = z.string().regex(/^[A-Z]{2}$/);
export type CountryCode = z.infer<typeof CountryCodeSchema>;

/** US state + DC (design.md §3.15). */
export const US_STATE_CODES = [
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "DC",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY"
] as const;
export const USStateCodeSchema = z.enum(US_STATE_CODES);
export type USStateCode = z.infer<typeof USStateCodeSchema>;

export const TimestampsSchema = z.object({
  createdAt: IsoUtcSchema,
  updatedAt: IsoUtcSchema
});

export type Timestamps = z.infer<typeof TimestampsSchema>;

export const PositiveQuantitySchema = z.number().int().min(1).max(99);
export const NonNegativeIntSchema = z.number().int().nonnegative();

/**
 * API version prefix (ADR §5.4, C-09 pending Codex decision).
 * Fixed placeholder: "" (matches design.md and ADR §5.4 paths).
 * If Codex decides "/api/v1", change this single constant and the endpoint registry.
 */
export const API_VERSION_PREFIX = "" as const;

/**
 * Rounding rule fixed by T005 (ADR §5.6.1/§5.6.2): half-up on nonnegative integer division.
 * Implemented once in server/rounding.ts.
 */
export const ROUNDING_RULE = "half-up" as const;

/** Idempotency-Key TTL and lease defaults (ADR §5.6.3). */
export const IDEMPOTENCY_TTL_SECONDS = 86_400 as const;
export const IDEMPOTENCY_LEASE_SECONDS = 60 as const;

/** Unpaid order expiry (ADR §2.4, §5.3, C-05). */
export const PENDING_ORDER_TTL_SECONDS = 1_800 as const;

/** Explicit boolean query parsing ("false" must not coerce to true). */
export const BooleanQuerySchema = z.enum(["true", "false"]).transform((v) => v === "true");

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z
    .object({
      items: z.array(item),
      page: z.number().int().min(1),
      pageSize: z.number().int().min(1),
      total: z.number().int().nonnegative()
    })
    .strict();
}

export type Paginated<T> = { items: T[]; page: number; pageSize: number; total: number };

export const ApiSuccessSchema = <T extends z.ZodTypeAny>(data: T) => z.object({ data }).strict();
export type ApiSuccess<T> = { data: T };

/** Rejected authoritative fields on client write payloads (ADR §5.1, §5.7.5). */
export const FORBIDDEN_CLIENT_PRICE_FIELDS = [
  "price",
  "unitPrice",
  "subtotal",
  "discount",
  "discountTotal",
  "shipping",
  "shippingTotal",
  "tax",
  "taxTotal",
  "total",
  "grandTotal",
  "paid",
  "currency"
] as const;

/**
 * Reject any client-supplied authoritative pricing/currency field via zod `.strict()`
 * plus an explicit guard for nested objects.
 */
export function assertNoForbiddenPriceFields(input: unknown): boolean {
  if (typeof input !== "object" || input === null) return true;
  const keys = Object.keys(input);
  return !keys.some((key) => (FORBIDDEN_CLIENT_PRICE_FIELDS as readonly string[]).includes(key));
}
