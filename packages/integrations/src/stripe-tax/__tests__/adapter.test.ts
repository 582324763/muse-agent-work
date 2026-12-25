import { describe, expect, it } from "vitest";
import { PriceQuoteFixture, TaxEstimateRequestV2Fixture } from "@lumora/core/fixtures";
import type { PriceQuote, TaxEstimateRequestV2 } from "@lumora/core/contracts";
import {
  ContractRuleError,
  buildDiscountAllocationBundle,
  buildStripeTaxQuoteV2,
  freezeOrderPriceSnapshot
} from "@lumora/core/server";
import { STRIPE_API_BASE_URL, StripeTaxEstimateProvider, type StripeTaxFetch } from "../adapter.js";
import { STRIPE_TAX_CALCULATION_PATH } from "../protocol.js";
import { verifyStripeSessionEquality } from "../equality.js";

const FROZEN_AT = "2026-12-24T00:00:00.000Z";
const TEST_KEY = "sk_test_example000000000000";
const PINNED_VERSION = "2024-09-30.acacia";

const TAX_REQUEST: TaxEstimateRequestV2 = TaxEstimateRequestV2Fixture;

const CALCULATION = {
  object: "tax.calculation",
  id: "txc_example_001",
  currency: "usd",
  livemode: false,
  tax_amount_exclusive: 210,
  tax_amount_inclusive: 0,
  amount_total: 2810
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function expectTaxConfigUnavailable(build: () => unknown, message: string): void {
  try {
    build();
    throw new Error("Expected ContractRuleError(TAX_CONFIG_UNAVAILABLE)");
  } catch (err) {
    expect(err).toBeInstanceOf(ContractRuleError);
    expect((err as ContractRuleError).code).toBe("TAX_CONFIG_UNAVAILABLE");
    expect((err as ContractRuleError).message).toContain(message);
  }
}

describe("StripeTaxEstimateProvider", () => {
  it("rejects live keys, restricted keys and missing or invalid Stripe-Version pins", () => {
    expectTaxConfigUnavailable(
      () =>
        new StripeTaxEstimateProvider({ apiKey: "sk_live_example", apiVersion: PINNED_VERSION }),
      "test-mode sk_test_ key"
    );
    expectTaxConfigUnavailable(
      () =>
        new StripeTaxEstimateProvider({ apiKey: "rk_test_example", apiVersion: PINNED_VERSION }),
      "test-mode sk_test_ key"
    );
    expectTaxConfigUnavailable(
      () => new StripeTaxEstimateProvider({ apiKey: "", apiVersion: PINNED_VERSION }),
      "test-mode sk_test_ key"
    );
    expectTaxConfigUnavailable(
      () =>
        new StripeTaxEstimateProvider({
          apiKey: TEST_KEY
        } as unknown as { apiKey: string; apiVersion: string }),
      "Stripe-Version must be explicitly pinned"
    );
    expectTaxConfigUnavailable(
      () => new StripeTaxEstimateProvider({ apiKey: TEST_KEY, apiVersion: "" }),
      "Invalid Stripe-Version pin"
    );
    expectTaxConfigUnavailable(
      () => new StripeTaxEstimateProvider({ apiKey: TEST_KEY, apiVersion: "not-a-version" }),
      "Invalid Stripe-Version pin"
    );
    expectTaxConfigUnavailable(
      () => new StripeTaxEstimateProvider({ apiKey: TEST_KEY, apiVersion: "2024-02-30" }),
      "Invalid Stripe-Version pin"
    );
    expectTaxConfigUnavailable(
      () => new StripeTaxEstimateProvider({ apiKey: TEST_KEY, apiVersion: "2019-01-01" }),
      "Invalid Stripe-Version pin"
    );
  });

  it("sends pinned Stripe-Version and core v2 per-line amounts", async () => {
    const calls: { input: string; init: RequestInit }[] = [];
    const transport: StripeTaxFetch = async (input, init) => {
      calls.push({ input, init });
      return jsonResponse(CALCULATION);
    };
    const provider = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: transport
    });

    const estimate = await provider.estimateTaxV2(TAX_REQUEST);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.input).toBe(`${STRIPE_API_BASE_URL}${STRIPE_TAX_CALCULATION_PATH}`);
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).toMatchObject({
      Authorization: `Bearer ${TEST_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": PINNED_VERSION
    });
    const body = new URLSearchParams(String(calls[0]?.init.body));
    expect(body.get("currency")).toBe("usd");
    expect(body.has("tax_behavior")).toBe(false);
    expect([...body.keys()].filter((key) => key.startsWith("discounts"))).toEqual([]);
    expect(body.get("customer_details[address_source]")).toBe("shipping");
    expect(body.get("customer_details[address][country]")).toBe("US");
    expect(body.get("line_items[0][amount]")).toBe("2000");
    expect(body.get("line_items[0][reference]")).toBe(
      "line-0:33333333-3333-4333-8333-333333333333"
    );
    expect(body.get("line_items[0][quantity]")).toBe("1");
    expect(body.get("line_items[0][tax_behavior]")).toBe("exclusive");
    expect(body.get("shipping_cost[amount]")).toBe("600");
    expect(body.get("shipping_cost[tax_behavior]")).toBe("exclusive");
    expect(estimate).toEqual({
      currency: "USD",
      taxAmountMinor: 210,
      taxBaseMinor: 2600,
      taxCalculationRef: "txc_example_001"
    });

    const quote: PriceQuote = {
      ...PriceQuoteFixture,
      discountTotal: { amountMinor: 400, currency: "USD" },
      taxTotal: { amountMinor: 210, currency: "USD" },
      total: { amountMinor: 2810, currency: "USD" },
      taxQuote: buildStripeTaxQuoteV2(estimate, TAX_REQUEST),
      pricingConfigVersion: {
        ...PriceQuoteFixture.pricingConfigVersion,
        version: "pcv-1",
        taxMode: "stripe_tax",
        taxRuleId: null,
        taxRuleVersion: null
      }
    };
    const snapshot = freezeOrderPriceSnapshot(quote, FROZEN_AT);
    const session = {
      object: "checkout.session",
      livemode: false,
      id: "cs_example_001",
      currency: "usd",
      amount_total: snapshot.total.amountMinor,
      total_details: { amount_tax: snapshot.taxTotal.amountMinor },
      metadata: {
        order_id: "order-1",
        tax_calculation_ref: estimate.taxCalculationRef
      }
    };
    expect(verifyStripeSessionEquality(snapshot, session, "order-1")).toBeNull();
    expect(
      verifyStripeSessionEquality(
        snapshot,
        { ...session, total_details: { amount_tax: 200 } },
        "order-1"
      )
    ).toBe("amount_mismatch");
  });

  it("does not call Stripe for all-zero net line requests", async () => {
    let called = false;
    const provider = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: async () => {
        called = true;
        return jsonResponse(CALCULATION);
      }
    });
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
    await expect(provider.estimateTaxV2(allZero.taxEstimateRequestV2)).rejects.toMatchObject({
      code: "TAX_CONFIG_UNAVAILABLE"
    });
    expect(called).toBe(false);
  });

  it("fails closed on shipping-only all-zero net line requests with zero HTTP calls", async () => {
    let called = false;
    const provider = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: async () => {
        called = true;
        return jsonResponse(CALCULATION);
      }
    });
    const shippingOnly = buildDiscountAllocationBundle({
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
    expect(shippingOnly.taxEstimateRequestV2.shippingMinor).toBe(600);
    let caught: unknown;
    try {
      await provider.estimateTaxV2(shippingOnly.taxEstimateRequestV2);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ContractRuleError);
    expect((caught as ContractRuleError).code).toBe("TAX_CONFIG_UNAVAILABLE");
    expect(called).toBe(false);
  });

  it("fails closed on contract-v1 estimateTax calls", async () => {
    let called = false;
    const provider = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: async () => {
        called = true;
        return jsonResponse(CALCULATION);
      }
    });
    await expect(provider.estimateTax()).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(called).toBe(false);
  });

  it("fails closed on transport, HTTP and JSON failures", async () => {
    const transportFailure = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: async () => {
        throw new Error("network down");
      }
    });
    await expect(transportFailure.estimateTaxV2(TAX_REQUEST)).rejects.toMatchObject({
      code: "TAX_CONFIG_UNAVAILABLE"
    });

    const httpFailure = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: async () => jsonResponse({ error: { message: "rejected" } }, 402)
    });
    await expect(httpFailure.estimateTaxV2(TAX_REQUEST)).rejects.toMatchObject({
      code: "TAX_CONFIG_UNAVAILABLE"
    });

    const nonJson = new StripeTaxEstimateProvider({
      apiKey: TEST_KEY,
      apiVersion: PINNED_VERSION,
      fetch: async () => new Response("not-json", { status: 200 })
    });
    await expect(nonJson.estimateTaxV2(TAX_REQUEST)).rejects.toMatchObject({
      code: "TAX_CONFIG_UNAVAILABLE"
    });
  });
});
