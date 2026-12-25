import { describe, expect, it } from "vitest";
import { TaxEstimateRequestV2Fixture } from "@lumora/core/fixtures";
import type { TaxEstimateRequestV2 } from "@lumora/core/contracts";
import {
  ContractRuleError,
  buildDiscountAllocationBundle,
  buildStripeTaxQuoteV2
} from "@lumora/core/server";
import {
  encodeStripeTaxCalculationParams,
  parseStripeTaxCalculation,
  stripeTaxLineReference,
  toStripeTaxCalculationParams
} from "../protocol.js";

const TAX_REQUEST: TaxEstimateRequestV2 = TaxEstimateRequestV2Fixture;
const VARIANT_A = "33333333-3333-4333-8333-333333333333";
const LINE_0_REFERENCE = `line-0:${VARIANT_A}`;

const CALCULATION = {
  object: "tax.calculation",
  id: "txc_example_001",
  currency: "usd",
  livemode: false,
  tax_amount_exclusive: 210,
  tax_amount_inclusive: 0,
  amount_total: 2810
};

function expectContractRuleError(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error(`Expected ContractRuleError(${code}) but no error was thrown`);
  } catch (err) {
    expect(err).toBeInstanceOf(ContractRuleError);
    expect((err as ContractRuleError).code).toBe(code);
  }
}

describe("Stripe Tax Calculation protocol mapping (contract v2)", () => {
  it("maps core-generated per-line net amounts with no top-level tax_behavior or discounts", () => {
    const params = toStripeTaxCalculationParams(TAX_REQUEST);
    expect(params.currency).toBe("usd");
    expect("tax_behavior" in params).toBe(false);
    expect("discounts" in params).toBe(false);
    expect(params.customer_details.address_source).toBe("shipping");
    expect(params.customer_details.address).toEqual({
      country: "US",
      state: "CA",
      postal_code: "94105"
    });
    expect(params.line_items).toEqual([
      { amount: 2000, reference: LINE_0_REFERENCE, quantity: 1, tax_behavior: "exclusive" }
    ]);
    expect(params.shipping_cost).toEqual({ amount: 600, tax_behavior: "exclusive" });

    const body = encodeStripeTaxCalculationParams(params);
    expect(body.get("currency")).toBe("usd");
    expect(body.has("tax_behavior")).toBe(false);
    expect([...body.keys()].filter((key) => key.startsWith("discounts"))).toEqual([]);
    expect(body.get("customer_details[address_source]")).toBe("shipping");
    expect(body.get("customer_details[address][country]")).toBe("US");
    expect(body.get("customer_details[address][state]")).toBe("CA");
    expect(body.get("customer_details[address][postal_code]")).toBe("94105");
    expect(body.get("line_items[0][amount]")).toBe("2000");
    expect(body.get("line_items[0][reference]")).toBe(LINE_0_REFERENCE);
    expect(body.get("line_items[0][quantity]")).toBe("1");
    expect(body.get("line_items[0][tax_behavior]")).toBe("exclusive");
    expect(body.get("shipping_cost[amount]")).toBe("600");
    expect(body.get("shipping_cost[tax_behavior]")).toBe("exclusive");
  });

  it("always sends address_source with customer_details[address] and companion fields", () => {
    const requests = [
      TAX_REQUEST,
      { ...TAX_REQUEST, shippingMinor: 0 },
      buildDiscountAllocationBundle({
        currency: "USD",
        lines: [
          { variantId: "variant-a", lineSubtotalMinor: 1000 },
          { variantId: "variant-b", lineSubtotalMinor: 2300 }
        ],
        discountMinor: 400,
        destination: { country: "US", state: "CA", postalCode: "94105" },
        shippingMinor: 600,
        pricingConfigVersion: "pcv-stripe-1"
      }).taxEstimateRequestV2
    ];
    const bodies = requests.map((request) =>
      encodeStripeTaxCalculationParams(toStripeTaxCalculationParams(request))
    );
    bodies.forEach((body, index) => {
      expect(body.get("currency")).toBe("usd");
      expect(body.get("customer_details[address_source]")).toBe("shipping");
      expect(body.get("customer_details[address][country]")).toBe("US");
      expect(body.get("customer_details[address][state]")).toBe("CA");
      expect(body.get("customer_details[address][postal_code]")).toBe("94105");
      expect(body.has("line_items[0][amount]")).toBe(true);
      expect(Number(body.get("line_items[0][amount]"))).toBeGreaterThan(0);
      expect(body.get("line_items[0][reference]")).toBe(
        stripeTaxLineReference(requests[index]!.lines[0]!)
      );
    });

    expect([...bodies[0]!.keys()].sort()).toEqual([
      "currency",
      "customer_details[address][country]",
      "customer_details[address][postal_code]",
      "customer_details[address][state]",
      "customer_details[address_source]",
      "line_items[0][amount]",
      "line_items[0][quantity]",
      "line_items[0][reference]",
      "line_items[0][tax_behavior]",
      "shipping_cost[amount]",
      "shipping_cost[tax_behavior]"
    ]);
  });

  it("consumes core Hamilton multi-line allocation without recomputing discounts", () => {
    const bundle = buildDiscountAllocationBundle({
      currency: "USD",
      lines: [
        { variantId: "variant-a", lineSubtotalMinor: 1000 },
        { variantId: "variant-b", lineSubtotalMinor: 2300 }
      ],
      discountMinor: 400,
      destination: { country: "US", state: "CA", postalCode: "94105" },
      shippingMinor: 600,
      pricingConfigVersion: "pcv-stripe-1"
    });
    const params = toStripeTaxCalculationParams(bundle.taxEstimateRequestV2);
    expect(params.line_items).toEqual([
      { amount: 879, reference: "line-0:variant-a", quantity: 1, tax_behavior: "exclusive" },
      { amount: 2021, reference: "line-1:variant-b", quantity: 1, tax_behavior: "exclusive" }
    ]);
    expect("tax_behavior" in params).toBe(false);
    expect("discounts" in params).toBe(false);
    const body = encodeStripeTaxCalculationParams(params);
    expect(body.get("line_items[0][amount]")).toBe("879");
    expect(body.get("line_items[0][reference]")).toBe("line-0:variant-a");
    expect(body.get("line_items[1][amount]")).toBe("2021");
    expect(body.get("line_items[1][reference]")).toBe("line-1:variant-b");
    expect(body.has("tax_behavior")).toBe(false);
    expect([...body.keys()].filter((key) => key.startsWith("discounts"))).toEqual([]);
  });

  it("sends deterministic unique references tied to core line identity", () => {
    const bundle = buildDiscountAllocationBundle({
      currency: "USD",
      lines: [
        { variantId: "variant-a", lineSubtotalMinor: 1000 },
        { variantId: "variant-b", lineSubtotalMinor: 1000 },
        { variantId: "variant-c", lineSubtotalMinor: 1000 }
      ],
      discountMinor: 500,
      eligibleLineIndexes: [0],
      destination: { country: "US", state: "CA", postalCode: "94105" },
      shippingMinor: 600,
      pricingConfigVersion: "pcv-stripe-1"
    });
    const bodyA = encodeStripeTaxCalculationParams(
      toStripeTaxCalculationParams(bundle.taxEstimateRequestV2)
    );
    const bodyB = encodeStripeTaxCalculationParams(
      toStripeTaxCalculationParams(bundle.taxEstimateRequestV2)
    );
    const references = [...bodyA.keys()]
      .filter((key) => /^line_items\[\d+\]\[reference\]$/.test(key))
      .map((key) => bodyA.get(key));
    expect(references).toEqual(["line-0:variant-a", "line-1:variant-b", "line-2:variant-c"]);
    expect(new Set(references).size).toBe(references.length);
    expect(references.every((ref) => typeof ref === "string" && ref.length <= 500)).toBe(true);
    expect([...bodyB.entries()]).toEqual([...bodyA.entries()]);
  });

  it("omits shipping cost and top-level discounts or tax_behavior", () => {
    const params = toStripeTaxCalculationParams({ ...TAX_REQUEST, shippingMinor: 0 });
    expect(params.shipping_cost).toBeUndefined();
    expect("tax_behavior" in params).toBe(false);
    expect("discounts" in params).toBe(false);
    const body = encodeStripeTaxCalculationParams(params);
    expect(body.has("shipping_cost[amount]")).toBe(false);
    expect(body.has("tax_behavior")).toBe(false);
    expect([...body.keys()].filter((key) => key.startsWith("discounts"))).toEqual([]);
  });

  it("fails closed on invalid v2 requests and negative net line amounts", () => {
    expectContractRuleError(
      () => toStripeTaxCalculationParams({ ...TAX_REQUEST, discountMinor: 2500 }),
      "BAD_REQUEST"
    );
    expectContractRuleError(
      () =>
        toStripeTaxCalculationParams({
          ...TAX_REQUEST,
          lines: [{ ...TAX_REQUEST.lines[0]!, netLineSubtotal: -1 }]
        }),
      "BAD_REQUEST"
    );
  });

  it("omits zero net lines but keeps positive lines, shipping and tax-base identity", () => {
    const partiallyDiscounted = buildDiscountAllocationBundle({
      currency: "USD",
      lines: [
        { variantId: "variant-a", lineSubtotalMinor: 1000 },
        { variantId: "variant-b", lineSubtotalMinor: 1000 }
      ],
      discountMinor: 1000,
      eligibleLineIndexes: [0],
      destination: { country: "US", state: "CA", postalCode: "94105" },
      shippingMinor: 600,
      pricingConfigVersion: "pcv-stripe-1"
    });
    const request = partiallyDiscounted.taxEstimateRequestV2;
    expect(request.lines.map((line) => line.netLineSubtotal)).toEqual([0, 1000]);

    const params = toStripeTaxCalculationParams(request);
    expect(params.line_items).toEqual([
      { amount: 1000, reference: "line-1:variant-b", quantity: 1, tax_behavior: "exclusive" }
    ]);
    expect(params.shipping_cost).toEqual({ amount: 600, tax_behavior: "exclusive" });
    expect("tax_behavior" in params).toBe(false);
    expect("discounts" in params).toBe(false);

    const body = encodeStripeTaxCalculationParams(params);
    expect(body.get("line_items[0][amount]")).toBe("1000");
    expect(body.get("line_items[0][reference]")).toBe("line-1:variant-b");
    expect(body.has("line_items[1][amount]")).toBe(false);
    expect(body.has("line_items[1][reference]")).toBe(false);
    expect(body.get("shipping_cost[amount]")).toBe("600");
    expect([...body.values()]).not.toContain("0");

    // Core verifies the expected base against the full request, including the omitted zero line.
    const result = parseStripeTaxCalculation(
      {
        ...CALCULATION,
        tax_amount_exclusive: 132,
        amount_total: 1732
      },
      request
    );
    expect(result.taxBaseMinor).toBe(1600);
    expect(result.taxAmountMinor).toBe(132);
    expect(buildStripeTaxQuoteV2(result, request).taxBaseMinor).toBe(1600);
  });

  it("fails closed on all-zero net lines including shipping-only", () => {
    const allZero = buildDiscountAllocationBundle({
      currency: "USD",
      lines: [
        { variantId: "variant-a", lineSubtotalMinor: 1000 },
        { variantId: "variant-b", lineSubtotalMinor: 1000 }
      ],
      discountMinor: 2000,
      destination: { country: "US", state: "CA", postalCode: "94105" },
      shippingMinor: 0,
      pricingConfigVersion: "pcv-stripe-1"
    });
    const allZeroShippingOnly = buildDiscountAllocationBundle({
      currency: "USD",
      lines: [
        { variantId: "variant-a", lineSubtotalMinor: 1000 },
        { variantId: "variant-b", lineSubtotalMinor: 1000 }
      ],
      discountMinor: 2000,
      destination: { country: "US", state: "CA", postalCode: "94105" },
      shippingMinor: 600,
      pricingConfigVersion: "pcv-stripe-1"
    });
    expect(allZero.taxEstimateRequestV2.lines.map((line) => line.netLineSubtotal)).toEqual([0, 0]);
    expectContractRuleError(
      () => toStripeTaxCalculationParams(allZero.taxEstimateRequestV2),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => toStripeTaxCalculationParams(allZeroShippingOnly.taxEstimateRequestV2),
      "TAX_CONFIG_UNAVAILABLE"
    );
  });
});

describe("Stripe Tax Calculation response parsing", () => {
  it("parses exclusive test-mode tax into a core-authoritative frozen TaxEstimateResult", () => {
    const result = parseStripeTaxCalculation(CALCULATION, TAX_REQUEST);
    expect(result).toEqual({
      currency: "USD",
      taxAmountMinor: 210,
      taxBaseMinor: 2600,
      taxCalculationRef: "txc_example_001"
    });
    expect(Object.isFrozen(result)).toBe(true);
    const taxQuote = buildStripeTaxQuoteV2(result, TAX_REQUEST);
    expect(taxQuote.taxMode).toBe("stripe_tax");
    expect(taxQuote.taxAmountMinor).toBe(210);
    expect(taxQuote.taxBaseMinor).toBe(2600);
    expect(taxQuote.configVersion).toBe("pcv-1");
  });

  it("fails closed when livemode is true or absent", () => {
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, livemode: true }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    const withoutLivemode = {
      object: CALCULATION.object,
      id: CALCULATION.id,
      currency: CALCULATION.currency,
      tax_amount_exclusive: CALCULATION.tax_amount_exclusive,
      tax_amount_inclusive: CALCULATION.tax_amount_inclusive,
      amount_total: CALCULATION.amount_total
    };
    expectContractRuleError(
      () => parseStripeTaxCalculation(withoutLivemode, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
  });

  it("delegates tax-base and v2 allocation drift detection to core buildStripeTaxQuoteV2", () => {
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, amount_total: 2800 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () =>
        parseStripeTaxCalculation(CALCULATION, {
          ...TAX_REQUEST,
          lines: [{ ...TAX_REQUEST.lines[0]!, netLineSubtotal: 1900 }]
        }),
      "BAD_REQUEST"
    );
  });

  it("fails closed on non-USD currency, inclusive tax, total drift and malformed payload", () => {
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, currency: "eur" }, TAX_REQUEST),
      "CURRENCY_UNSUPPORTED"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, object: "tax.transaction" }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, id: "" }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, tax_amount_exclusive: -1 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, tax_amount_exclusive: 1.5 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, amount_total: 100 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
  });

  it("fails closed when tax_amount_inclusive is missing, non-integer or non-zero", () => {
    const withoutInclusiveTax = {
      object: CALCULATION.object,
      id: CALCULATION.id,
      currency: CALCULATION.currency,
      livemode: CALCULATION.livemode,
      tax_amount_exclusive: CALCULATION.tax_amount_exclusive,
      amount_total: CALCULATION.amount_total
    };
    expectContractRuleError(
      () => parseStripeTaxCalculation(withoutInclusiveTax, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, tax_amount_inclusive: 0.5 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, tax_amount_inclusive: -1 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectContractRuleError(
      () => parseStripeTaxCalculation({ ...CALCULATION, tax_amount_inclusive: 210 }, TAX_REQUEST),
      "TAX_CONFIG_UNAVAILABLE"
    );
  });
});
