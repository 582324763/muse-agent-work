import {
  TaxEstimateRequestV2Schema,
  TaxEstimateResultSchema,
  type DiscountAllocatedLineV2,
  type TaxEstimateRequestV2
} from "@lumora/core/contracts";
import {
  ContractRuleError,
  buildStripeTaxQuoteV2,
  type TaxEstimateResult
} from "@lumora/core/server";

/**
 * Raw Stripe Tax Calculation protocol mapping (T303, contract v2, ADR §2.8.5/§5.6.1).
 * W3 maps only the provider wire format and consumes core-generated per-line discount
 * allocation (`netLineSubtotal`). Currency, v2 allocation invariants, expected US tax base
 * and quote freezing stay authoritative in @lumora/core/server.
 */

export const STRIPE_TAX_CALCULATION_PATH = "/v1/tax/calculations" as const;
export const STRIPE_TAX_CURRENCY = "usd" as const;
export const STRIPE_TAX_BEHAVIOR = "exclusive" as const;
/** Core `destination` is the shipping address; Stripe requires `address_source=shipping`. */
export const STRIPE_TAX_ADDRESS_SOURCE = "shipping" as const;

export interface StripeTaxLineItemParam {
  amount: number;
  /** Stripe requires a unique reference per line item (max 500 chars) for tax reports. */
  reference: string;
  quantity: number;
  tax_behavior: "exclusive";
}

export interface StripeTaxCalculationParams {
  currency: "usd";
  customer_details: {
    address_source: "shipping";
    address: {
      country: string;
      state: string;
      postal_code: string;
    };
  };
  line_items: StripeTaxLineItemParam[];
  shipping_cost?: { amount: number; tax_behavior: "exclusive" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseV2Request(request: TaxEstimateRequestV2): TaxEstimateRequestV2 {
  try {
    return TaxEstimateRequestV2Schema.parse(request);
  } catch (err) {
    if (err instanceof ContractRuleError) throw err;
    throw new ContractRuleError("BAD_REQUEST", "Invalid contract-v2 tax estimate request");
  }
}

function assertNonNegativeMinor(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", `Invalid Stripe Tax ${field}`);
  }
  return value;
}

function assertTaxRef(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > 200) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", `Invalid Stripe Tax ${field}`);
  }
  return value.trim();
}

/**
 * Derive a deterministic Stripe line-item reference from core's frozen contract-v2 line identity.
 * `lineIndex` is unique and order-stable by TaxEstimateRequestV2Schema, and `variantId` ties the
 * reference to the concrete order line for tax-report reconciliation; well under Stripe's 500-char
 * limit and independent of which zero-net lines are omitted from the wire body.
 */
export function stripeTaxLineReference(
  line: Pick<DiscountAllocatedLineV2, "lineIndex" | "variantId">
): string {
  return `line-${line.lineIndex}:${line.variantId}`;
}

/**
 * Map a core-generated contract-v2 TaxEstimateRequest to Stripe Tax Calculation parameters.
 * Each line item carries core's `netLineSubtotal` (post-discount); Stripe Tax Calculation has
 * no top-level `tax_behavior` or `discounts`, so no discount allocation is recomputed here.
 * Zero-net lines are omitted from the Stripe wire format (they contribute 0 to the tax base);
 * the full core request is still passed to `parseStripeTaxCalculation` for core verification.
 */
export function toStripeTaxCalculationParams(
  request: TaxEstimateRequestV2
): StripeTaxCalculationParams {
  const req = parseV2Request(request);
  const lineItems: StripeTaxLineItemParam[] = [];
  for (const line of req.lines) {
    if (line.netLineSubtotal < 0) {
      throw new ContractRuleError(
        "TAX_CONFIG_UNAVAILABLE",
        "Stripe Tax line item net amount must not be negative"
      );
    }
    if (line.netLineSubtotal === 0) continue;
    lineItems.push({
      amount: line.netLineSubtotal,
      reference: stripeTaxLineReference(line),
      quantity: 1,
      tax_behavior: STRIPE_TAX_BEHAVIOR
    });
  }
  // All-zero net lines (including shipping-only) have no provider-side purchase to tax;
  // do not fabricate a calculation reference or amount. Path awaits W2/Codex decision.
  if (lineItems.length === 0) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Stripe Tax calculation requires at least one positive net line"
    );
  }

  const shippingCost =
    req.shippingMinor > 0
      ? { amount: req.shippingMinor, tax_behavior: STRIPE_TAX_BEHAVIOR }
      : undefined;
  const wireBaseMinor =
    lineItems.reduce((sum, line) => sum + line.amount, 0) + (shippingCost?.amount ?? 0);
  const coreBaseMinor = Math.max(0, req.subtotalMinor - req.discountMinor) + req.shippingMinor;
  if (wireBaseMinor !== coreBaseMinor) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Stripe Tax wire base must equal core post-discount merchandise subtotal + shipping"
    );
  }

  return {
    currency: STRIPE_TAX_CURRENCY,
    customer_details: {
      address_source: STRIPE_TAX_ADDRESS_SOURCE,
      address: {
        country: req.destination.country,
        state: req.destination.state,
        postal_code: req.destination.postalCode
      }
    },
    line_items: lineItems,
    ...(shippingCost !== undefined ? { shipping_cost: shippingCost } : {})
  };
}

/** Encode Stripe form parameters with bracket notation; no secrets or PII beyond the address. */
export function encodeStripeTaxCalculationParams(
  params: StripeTaxCalculationParams
): URLSearchParams {
  const body = new URLSearchParams();
  body.set("currency", params.currency);
  body.set("customer_details[address_source]", params.customer_details.address_source);
  body.set("customer_details[address][country]", params.customer_details.address.country);
  body.set("customer_details[address][state]", params.customer_details.address.state);
  body.set("customer_details[address][postal_code]", params.customer_details.address.postal_code);
  params.line_items.forEach((line, index) => {
    body.set(`line_items[${index}][amount]`, String(line.amount));
    body.set(`line_items[${index}][reference]`, line.reference);
    body.set(`line_items[${index}][quantity]`, String(line.quantity));
    body.set(`line_items[${index}][tax_behavior]`, line.tax_behavior);
  });
  if (params.shipping_cost !== undefined) {
    body.set("shipping_cost[amount]", String(params.shipping_cost.amount));
    body.set("shipping_cost[tax_behavior]", params.shipping_cost.tax_behavior);
  }
  return body;
}

/**
 * Parse a raw Stripe Tax Calculation response into the frozen TaxEstimateResult port DTO.
 * The tax base is read from Stripe's exclusive response (`amount_total - tax_amount_exclusive`);
 * core's `buildStripeTaxQuoteV2` is the single authority for the expected USD tax base and
 * v2 allocation invariants. Any drift fails closed with TAX_CONFIG_UNAVAILABLE.
 */
export function parseStripeTaxCalculation(
  raw: unknown,
  request: TaxEstimateRequestV2
): TaxEstimateResult {
  const req = parseV2Request(request);
  if (!isRecord(raw) || raw.object !== "tax.calculation") {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Unexpected Stripe Tax Calculation object"
    );
  }
  if (raw.livemode !== false) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Stripe Tax calculation must be test-mode (livemode=false)"
    );
  }
  if (typeof raw.currency !== "string" || raw.currency.toLowerCase() !== "usd") {
    throw new ContractRuleError("CURRENCY_UNSUPPORTED", "Stripe Tax Calculation must be USD");
  }
  const taxCalculationRef = assertTaxRef(raw.id, "calculation id");
  const taxAmountMinor = assertNonNegativeMinor(raw.tax_amount_exclusive, "tax_amount_exclusive");
  const amountTotalMinor = assertNonNegativeMinor(raw.amount_total, "amount_total");
  const taxAmountInclusive = assertNonNegativeMinor(
    raw.tax_amount_inclusive,
    "tax_amount_inclusive"
  );
  if (taxAmountInclusive !== 0) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Inclusive tax is unsupported; exclusive pricing is required"
    );
  }
  if (amountTotalMinor < taxAmountMinor) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Stripe amount_total must cover exclusive tax"
    );
  }

  const parsed = TaxEstimateResultSchema.safeParse({
    currency: "USD",
    taxAmountMinor,
    taxBaseMinor: amountTotalMinor - taxAmountMinor,
    taxCalculationRef
  });
  if (!parsed.success) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid external tax estimate result");
  }
  buildStripeTaxQuoteV2(parsed.data, req);
  return Object.freeze(parsed.data);
}
