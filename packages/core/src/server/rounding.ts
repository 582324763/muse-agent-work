import {
  ExchangeRateStringSchema,
  ROUNDING_RULE,
  type CurrencyCode,
  type DisplayMoney,
  type ExchangeQuoteCurrency
} from "../contracts/common.js";

/**
 * Single rounding implementation for the entire domain (ADR §5.1, §5.6.1, §5.6.2).
 * T005-fixed rule: half-up (round half away from zero for nonnegative values),
 * performed with BigInt integer arithmetic only. Never use JS binary floats for money.
 */

export class ContractRuleError extends Error {
  constructor(
    public readonly code: string,
    message?: string
  ) {
    super(message ? `${code}: ${message}` : code);
    this.name = "ContractRuleError";
  }
}

/** round(numerator / denominator) half-up for nonnegative integers. */
export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n || denominator <= 0n) {
    throw new ContractRuleError(
      "BAD_REQUEST",
      "roundHalfUpDiv requires numerator >= 0 and denominator > 0"
    );
  }
  return (2n * numerator + denominator) / (2n * denominator);
}

function assertSafeAmount(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ContractRuleError("BAD_REQUEST", "Monetary value exceeds MAX_SAFE_INTEGER");
  }
  return Number(value);
}

/** Apply integer basis points (0..10000) with the single half-up rounding function. */
export function roundBp(amountMinor: number, rateBp: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new ContractRuleError("BAD_REQUEST", "amountMinor must be a nonnegative safe integer");
  }
  if (!Number.isSafeInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new ContractRuleError("BAD_REQUEST", "rateBp must be an integer between 0 and 10000");
  }
  return assertSafeAmount(roundHalfUpDiv(BigInt(amountMinor) * BigInt(rateBp), 10_000n));
}

/** Parse a positive fixed-point decimal string into an exact rational (max 8 fraction digits). */
export function parseExchangeRateDecimal(rate: string): { numerator: bigint; denominator: bigint } {
  const parsed = ExchangeRateStringSchema.safeParse(rate);
  if (!parsed.success) {
    throw new ContractRuleError("BAD_REQUEST", "Invalid exchange rate decimal string");
  }
  const [whole, fraction = ""] = parsed.data.split(".");
  const scale = 8;
  const padded = fraction.padEnd(scale, "0");
  return {
    numerator: BigInt(whole ?? "0") * 10n ** BigInt(scale) + BigInt(padded),
    denominator: 10n ** BigInt(scale)
  };
}

/**
 * Display-only conversion (ADR §5.6.2).
 * USD is the only settlement currency; the result is never accepted by checkout/payment/refund.
 */
export function convertForDisplay(
  amountMinorUsd: number,
  rate: string,
  targetCurrency: CurrencyCode,
  rateVersion: string
): DisplayMoney {
  if (!Number.isSafeInteger(amountMinorUsd) || amountMinorUsd < 0) {
    throw new ContractRuleError("BAD_REQUEST", "amountMinorUsd must be a nonnegative safe integer");
  }
  let targetMinor: number;
  if (targetCurrency === "USD") {
    targetMinor = amountMinorUsd;
  } else {
    const { numerator, denominator } = parseExchangeRateDecimal(rate);
    targetMinor = assertSafeAmount(roundHalfUpDiv(BigInt(amountMinorUsd) * numerator, denominator));
  }
  return {
    amountMinor: targetMinor,
    currency: targetCurrency,
    displayOnly: true,
    sourceAmountMinor: amountMinorUsd,
    sourceCurrency: "USD",
    rateVersion: targetCurrency === "USD" ? "USD" : rateVersion
  };
}

export const DISPLAY_CONVERSION_RULE = {
  rounding: ROUNDING_RULE,
  maxRateFractionDigits: 8,
  targetMinorUnitExponent: 2
} as const;

export type DisplayQuoteCurrency = ExchangeQuoteCurrency;
