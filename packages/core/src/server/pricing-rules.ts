import { type ExchangeQuoteCurrency, type IsoUtc } from "../contracts/common.js";
import { type FreeShippingProgress } from "../contracts/cart.js";
import { type ExchangeRate } from "../contracts/exchange-rate.js";
import { OrderPriceSnapshotSchema, type OrderPriceSnapshot } from "../contracts/order.js";
import {
  FREE_SHIPPING_BASIS,
  TAX_BASE_GOODS_BASIS,
  PriceQuoteSchema,
  TaxEstimateRequestSchema,
  TaxEstimateRequestV2Schema,
  TaxEstimateResultSchema,
  TaxQuoteSchema,
  type PriceQuote,
  type ShippingDestination,
  type ShippingOption,
  type ShippingRule,
  type ShippingZone,
  type TaxEstimateRequest,
  type TaxEstimateRequestV2,
  type TaxEstimateResult,
  type TaxQuote,
  type TaxRateRule,
  type TaxSettings
} from "../contracts/pricing.js";
import { type MismatchType } from "../contracts/payment.js";
import { ContractRuleError, roundBp } from "./rounding.js";

/**
 * Deterministic shipping & manual tax pure rules, snapshot freeze and equality check
 * (ADR §5.6.1, §5.7.2, §5.7.5). W2 core is the single implementation; W3/W4 consume it.
 */

export function isEffectiveAt(
  config: { enabled: boolean; effectiveFrom: IsoUtc; effectiveTo: IsoUtc | null },
  now: IsoUtc
): boolean {
  return (
    config.enabled &&
    config.effectiveFrom <= now &&
    (config.effectiveTo === null || config.effectiveTo > now)
  );
}

function matchesZone(zone: ShippingZone, destination: ShippingDestination): boolean {
  if (!zone.countries.includes(destination.country)) return false;
  if (
    zone.subdivisions &&
    zone.subdivisions.length > 0 &&
    !zone.subdivisions.includes(destination.state)
  ) {
    return false;
  }
  if (zone.postalPrefixes && zone.postalPrefixes.length > 0) {
    const hit = zone.postalPrefixes.some((prefix) => destination.postalCode.startsWith(prefix));
    if (!hit) return false;
  }
  return true;
}

export interface ShippingEvaluationInput {
  destination: ShippingDestination;
  subtotalMinor: number;
  discountMinor: number;
  zones: readonly ShippingZone[];
  rules: readonly ShippingRule[];
  now: IsoUtc;
  configVersion: string;
}

export interface ShippingEvaluationResult {
  option: ShippingOption;
  zone: ShippingZone;
  rule: ShippingRule;
}

/** Free shipping threshold basis (T005-fixed): post-discount merchandise subtotal, excl. shipping & tax. */
export function freeShippingProgress(
  subtotalMinor: number,
  discountMinor: number,
  thresholdMinor: number
): FreeShippingProgress {
  const merchMinor = Math.max(0, subtotalMinor - discountMinor);
  const remainingMinor = Math.max(0, thresholdMinor - merchMinor);
  return { thresholdMinor, remainingMinor, qualified: merchMinor >= thresholdMinor };
}

export function evaluateShipping(input: ShippingEvaluationInput): ShippingEvaluationResult {
  const activeZones = input.zones
    .filter((z) => isEffectiveAt(z, input.now) && matchesZone(z, input.destination))
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const zone = activeZones[0];
  if (!zone) {
    throw new ContractRuleError(
      "SHIPPING_UNAVAILABLE",
      "No active shipping zone matches the destination"
    );
  }

  const activeRules = input.rules
    .filter((r) => r.zoneId === zone.id && isEffectiveAt(r, input.now))
    .sort((a, b) => a.fixedRateMinor - b.fixedRateMinor || a.code.localeCompare(b.code));
  const rule = activeRules[0];
  if (!rule) {
    throw new ContractRuleError(
      "SHIPPING_UNAVAILABLE",
      "No active shipping rule for the matched zone"
    );
  }

  const progress = freeShippingProgress(
    input.subtotalMinor,
    input.discountMinor,
    rule.freeShippingThresholdMinor ?? Number.MAX_SAFE_INTEGER
  );
  const priceMinor = progress.qualified ? 0 : rule.fixedRateMinor;

  return {
    zone,
    rule,
    option: {
      code: rule.code,
      label: rule.name,
      price: { amountMinor: priceMinor, currency: "USD" },
      zoneId: zone.id,
      ruleId: rule.id,
      ruleVersion: rule.version,
      freeShippingThresholdMinor: rule.freeShippingThresholdMinor,
      configVersion: input.configVersion
    }
  };
}

export interface ManualTaxEvaluationInput {
  destination: ShippingDestination;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  rules: readonly TaxRateRule[];
  now: IsoUtc;
  configVersion: string;
}

function matchesTaxRule(rule: TaxRateRule, destination: ShippingDestination): boolean {
  if (rule.country !== destination.country) return false;
  if (rule.state !== undefined && rule.state !== destination.state) return false;
  if (rule.postalPrefixes && rule.postalPrefixes.length > 0) {
    if (!rule.postalPrefixes.some((prefix) => destination.postalCode.startsWith(prefix)))
      return false;
  }
  return true;
}

/**
 * Manual tax pure rule (ADR §5.6.1).
 * Tax base = post-discount merchandise subtotal (if appliesToGoods) + shipping (if appliesToShipping).
 * No matching rule is an explicit error; 0% tax must be represented by a rateBp=0 rule.
 */
export function evaluateManualTax(input: ManualTaxEvaluationInput): TaxQuote {
  const candidates = input.rules
    .filter((r) => isEffectiveAt(r, input.now) && matchesTaxRule(r, input.destination))
    .sort(
      (a, b) =>
        Number(b.state !== undefined) - Number(a.state !== undefined) ||
        b.effectiveFrom.localeCompare(a.effectiveFrom) ||
        a.id.localeCompare(b.id)
    );
  const rule = candidates[0];
  if (!rule) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "No active tax rate rule matches the destination"
    );
  }

  const goodsBase = Math.max(0, input.subtotalMinor - input.discountMinor);
  const taxBaseMinor =
    (rule.appliesToGoods ? goodsBase : 0) + (rule.appliesToShipping ? input.shippingMinor : 0);
  const taxAmountMinor = roundBp(taxBaseMinor, rule.rateBp);

  return {
    currency: "USD",
    taxMode: "manual",
    taxBaseMinor,
    taxAmountMinor,
    taxRuleId: rule.id,
    taxRateBp: rule.rateBp,
    taxCalculationRef: null,
    configVersion: input.configVersion
  };
}

interface StripeTaxQuoteBase {
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  pricingConfigVersion: string;
}

/**
 * Single core freeze logic shared by v1 and v2 tax estimate requests; no second rounding rule.
 * Currency precheck stays at both public entries (string-only for frozen v1 compatibility);
 * this helper must let TaxEstimateResultSchema map missing/non-string currency to
 * TAX_CONFIG_UNAVAILABLE.
 */
function freezeStripeTaxQuoteFromValidatedBase(
  estimate: TaxEstimateResult,
  req: StripeTaxQuoteBase
): TaxQuote {
  const parsedEstimate = TaxEstimateResultSchema.safeParse(estimate);
  if (!parsedEstimate.success) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid external tax estimate result");
  }
  const est = parsedEstimate.data;
  const expectedBaseMinor = Math.max(0, req.subtotalMinor - req.discountMinor) + req.shippingMinor;
  if (!Number.isSafeInteger(expectedBaseMinor) || est.taxBaseMinor !== expectedBaseMinor) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "External taxBaseMinor must equal post-discount merchandise subtotal + shipping"
    );
  }
  return Object.freeze(
    TaxQuoteSchema.parse({
      currency: "USD",
      taxMode: "stripe_tax",
      taxBaseMinor: est.taxBaseMinor,
      taxAmountMinor: est.taxAmountMinor,
      taxRuleId: null,
      taxRateBp: null,
      taxCalculationRef: est.taxCalculationRef,
      configVersion: req.pricingConfigVersion
    })
  );
}

/**
 * Freeze a `stripe_tax` TaxQuote from the external TaxEstimateProvider result BEFORE
 * Checkout Session creation (ADR §5.6.1, §5.7.2, §5.7.5). Core fixes the USD tax base
 * as post-discount merchandise subtotal + shipping; no manual tax rate is combined.
 * Accepts ONLY frozen v1 requests; a contract-v2 request is rejected (BAD_REQUEST).
 */
export function buildStripeTaxQuote(
  estimate: TaxEstimateResult,
  request: TaxEstimateRequest
): TaxQuote {
  if (
    (typeof request.currency === "string" && request.currency !== "USD") ||
    (typeof estimate.currency === "string" && estimate.currency !== "USD")
  ) {
    throw new ContractRuleError("CURRENCY_UNSUPPORTED", "Authoritative tax estimate must be USD");
  }
  const parsedRequest = TaxEstimateRequestSchema.safeParse(request);
  if (!parsedRequest.success) {
    throw new ContractRuleError("BAD_REQUEST", "Invalid tax estimate request");
  }
  return freezeStripeTaxQuoteFromValidatedBase(estimate, parsedRequest.data);
}

/**
 * Contract v2 entry: validates the core-generated per-line allocation (including
 * sum(A_i)=D and sum(N_i)=subtotal-D) before freezing the same authoritative TaxQuote.
 * Manual tax authority (`evaluateManualTax` + `roundBp`) is unchanged.
 */
export function buildStripeTaxQuoteV2(
  estimate: TaxEstimateResult,
  request: TaxEstimateRequestV2
): TaxQuote {
  if (
    (typeof request.currency === "string" && request.currency !== "USD") ||
    (typeof estimate.currency === "string" && estimate.currency !== "USD")
  ) {
    throw new ContractRuleError("CURRENCY_UNSUPPORTED", "Authoritative tax estimate must be USD");
  }
  const parsedRequest = TaxEstimateRequestV2Schema.safeParse(request);
  if (!parsedRequest.success) {
    throw new ContractRuleError("BAD_REQUEST", "Invalid contract-v2 tax estimate request");
  }
  return freezeStripeTaxQuoteFromValidatedBase(estimate, parsedRequest.data);
}

/** Config-level mutual exclusion: one authoritative tax mode per environment (ADR §5.6.1, C-04). */
export function assertSingleTaxMode(settings: readonly TaxSettings[]): void {
  const active = settings.filter((s) => s.enabled);
  if (active.length === 0) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "No enabled tax settings for the environment"
    );
  }
  const modes = new Set(active.map((s) => s.mode));
  if (modes.size > 1) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "manual and stripe_tax must not be enabled simultaneously"
    );
  }
}

/** Single formula assertion: subtotal + shipping + tax - discount = total, total >= 0, USD only. */
export function assertPricingFormula(values: {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
}): void {
  if (values.currency !== "USD") {
    throw new ContractRuleError("CURRENCY_UNSUPPORTED", "Authoritative pricing must be USD");
  }
  if (
    !Number.isSafeInteger(values.subtotalMinor) ||
    !Number.isSafeInteger(values.discountMinor) ||
    !Number.isSafeInteger(values.shippingMinor) ||
    !Number.isSafeInteger(values.taxMinor) ||
    !Number.isSafeInteger(values.totalMinor) ||
    values.subtotalMinor < 0 ||
    values.discountMinor < 0 ||
    values.shippingMinor < 0 ||
    values.taxMinor < 0 ||
    values.totalMinor < 0
  ) {
    throw new ContractRuleError("BAD_REQUEST", "All amounts must be nonnegative safe integers");
  }
  if (values.discountMinor > values.subtotalMinor + values.shippingMinor + values.taxMinor) {
    throw new ContractRuleError(
      "BAD_REQUEST",
      "Discount must not exceed subtotal + shipping + tax"
    );
  }
  if (
    values.subtotalMinor + values.shippingMinor + values.taxMinor - values.discountMinor !==
    values.totalMinor
  ) {
    throw new ContractRuleError("BAD_REQUEST", "subtotal + shipping + tax - discount != total");
  }
}

/**
 * Freeze an immutable order price snapshot from a validated PriceQuote.
 * Must be called BEFORE creating the Checkout Session (ADR §2.4, §5.6.1, §5.6.2).
 */
export function freezeOrderPriceSnapshot(quote: PriceQuote, frozenAt: IsoUtc): OrderPriceSnapshot {
  const parsedQuote = PriceQuoteSchema.safeParse(quote);
  if (!parsedQuote.success) {
    throw new ContractRuleError("BAD_REQUEST", "Invalid price quote");
  }
  const parsed = parsedQuote.data;
  assertPricingFormula({
    subtotalMinor: parsed.subtotal.amountMinor,
    discountMinor: parsed.discountTotal.amountMinor,
    shippingMinor: parsed.shippingTotal.amountMinor,
    taxMinor: parsed.taxTotal.amountMinor,
    totalMinor: parsed.total.amountMinor,
    currency: parsed.currency
  });
  // PriceQuoteSchema validation above enforces taxQuote.taxMode === pricingConfigVersion.taxMode
  // and TaxQuoteSchema enforces stripe_tax<->taxCalculationRef; validate the produced
  // snapshot against OrderPriceSnapshotSchema as well so no contradictory config can freeze.
  const parsedSnapshot = OrderPriceSnapshotSchema.safeParse({
    snapshotVersion: 1 as const,
    currency: "USD" as const,
    subtotal: { ...parsed.subtotal },
    discountTotal: { ...parsed.discountTotal },
    shippingTotal: { ...parsed.shippingTotal },
    taxTotal: { ...parsed.taxTotal },
    total: { ...parsed.total },
    taxMode: parsed.taxQuote.taxMode,
    pricingConfigVersion: parsed.pricingConfigVersion,
    shippingZoneId: parsed.shippingOption.zoneId,
    shippingRuleId: parsed.shippingOption.ruleId,
    taxRuleId: parsed.taxQuote.taxRuleId,
    taxCalculationRef: parsed.taxQuote.taxCalculationRef,
    frozenAt
  });
  if (!parsedSnapshot.success) {
    throw new ContractRuleError("BAD_REQUEST", "Invalid order price snapshot");
  }
  return Object.freeze(parsedSnapshot.data);
}

export interface ExternalPaymentFacts {
  currency: string;
  amountMinor: number;
  /** Order id from provider metadata.order_id. */
  orderId?: string | null;
  /** Order id of the frozen snapshot being validated; caller supplies it. */
  snapshotOrderId?: string;
  providerPaymentId?: string;
  alreadyPaid?: boolean;
  /** Optional external tax facts for `stripe_tax` equality gate (ADR §5.6.1, §5.7.5). */
  taxAmountMinor?: number;
  taxCalculationRef?: string | null;
}

/** Classify mismatch without ever mutating the snapshot; null means exact equality. */
export function classifySnapshotMismatch(
  snapshot: OrderPriceSnapshot,
  facts: ExternalPaymentFacts
): MismatchType | null {
  if (facts.currency !== "USD" || snapshot.currency !== "USD") return "currency_mismatch";
  if (facts.snapshotOrderId !== undefined && facts.orderId !== facts.snapshotOrderId)
    return "order_mismatch";
  if (
    facts.snapshotOrderId === undefined &&
    (facts.orderId === undefined || facts.orderId === null || facts.orderId === "")
  ) {
    return "order_mismatch";
  }
  if (facts.amountMinor !== snapshot.total.amountMinor) return "amount_mismatch";
  if (
    facts.taxAmountMinor !== undefined &&
    facts.taxAmountMinor !== snapshot.taxTotal.amountMinor
  ) {
    return "amount_mismatch";
  }
  if (
    facts.taxCalculationRef !== undefined &&
    facts.taxCalculationRef !== snapshot.taxCalculationRef
  ) {
    return "amount_mismatch";
  }
  if (facts.alreadyPaid) return "duplicate_payment";
  return null;
}

/** Webhook equality gate: throws ContractRuleError(mismatchType) on any difference; never rewrites amounts. */
export function assertSnapshotEquality(
  snapshot: OrderPriceSnapshot,
  facts: ExternalPaymentFacts
): void {
  const mismatch = classifySnapshotMismatch(snapshot, facts);
  if (mismatch !== null) {
    throw new ContractRuleError(mismatch, `Snapshot equality failed: ${mismatch}`);
  }
}

/**
 * Active exchange rate selection (ADR §5.6.2):
 * enabled && effectiveFrom <= now && (effectiveTo === null || effectiveTo > now);
 * latest effectiveFrom, tie-break by version descending then id.
 */
export function selectActiveExchangeRate(
  rates: readonly ExchangeRate[],
  now: IsoUtc,
  quoteCurrency: ExchangeQuoteCurrency
): ExchangeRate | null {
  const eligible = rates
    .filter(
      (r) => r.baseCurrency === "USD" && r.quoteCurrency === quoteCurrency && isEffectiveAt(r, now)
    )
    .sort(
      (a, b) =>
        b.effectiveFrom.localeCompare(a.effectiveFrom) ||
        b.version.localeCompare(a.version) ||
        a.id.localeCompare(b.id)
    );
  return eligible[0] ?? null;
}

export const PRICING_BASIS = {
  freeShipping: FREE_SHIPPING_BASIS,
  taxBaseGoods: TAX_BASE_GOODS_BASIS
} as const;
