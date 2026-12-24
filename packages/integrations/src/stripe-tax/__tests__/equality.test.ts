import { describe, expect, it } from "vitest";
import {
  OrderPriceSnapshotFixture,
  PriceQuoteFixture,
  TaxEstimateRequestV2Fixture
} from "@lumora/core/fixtures";
import type { PriceQuote, TaxEstimateRequestV2 } from "@lumora/core/contracts";
import {
  ContractRuleError,
  buildStripeTaxQuoteV2,
  freezeOrderPriceSnapshot,
  type TaxEstimateResult
} from "@lumora/core/server";
import {
  CHECKOUT_COMPLETED_EVENT_TYPE,
  assertStripeSessionEquality,
  extractStripeSessionTaxFacts,
  verifyStripeSessionEquality
} from "../equality.js";

const FROZEN_AT = "2026-12-24T00:00:00.000Z";

const TAX_REQUEST: TaxEstimateRequestV2 = TaxEstimateRequestV2Fixture;

const ESTIMATE: TaxEstimateResult = {
  currency: "USD",
  taxAmountMinor: 210,
  taxBaseMinor: 2600,
  taxCalculationRef: "txc_example_001"
};

const STRIPE_QUOTE: PriceQuote = {
  ...PriceQuoteFixture,
  discountTotal: { amountMinor: 400, currency: "USD" },
  taxTotal: { amountMinor: 210, currency: "USD" },
  total: { amountMinor: 2810, currency: "USD" },
  taxQuote: buildStripeTaxQuoteV2(ESTIMATE, TAX_REQUEST),
  pricingConfigVersion: {
    ...PriceQuoteFixture.pricingConfigVersion,
    version: "pcv-1",
    taxMode: "stripe_tax",
    taxRuleId: null,
    taxRuleVersion: null
  }
};

const SNAPSHOT = freezeOrderPriceSnapshot(STRIPE_QUOTE, FROZEN_AT);

const SESSION = {
  object: "checkout.session",
  livemode: false,
  id: "cs_example_001",
  currency: "usd",
  amount_total: 2810,
  total_details: { amount_tax: 210 },
  metadata: { order_id: "order-1", tax_calculation_ref: "txc_example_001" }
};

const EVENT = {
  object: "event",
  type: CHECKOUT_COMPLETED_EVENT_TYPE,
  data: { object: SESSION }
};

function asEvent(session: Record<string, unknown>): {
  object: string;
  type: string;
  data: { object: unknown };
} {
  return { object: "event", type: CHECKOUT_COMPLETED_EVENT_TYPE, data: { object: session } };
}

function expectTaxConfigUnavailable(fn: () => unknown, message?: string): void {
  try {
    fn();
    throw new Error("Expected ContractRuleError(TAX_CONFIG_UNAVAILABLE)");
  } catch (err) {
    expect(err).toBeInstanceOf(ContractRuleError);
    expect((err as ContractRuleError).code).toBe("TAX_CONFIG_UNAVAILABLE");
    if (message !== undefined) expect((err as ContractRuleError).message).toContain(message);
  }
}

describe("Stripe Tax session equality gate", () => {
  it("extracts tax facts from both raw session and checkout.session.completed event", () => {
    const expected = {
      sessionId: "cs_example_001",
      orderId: "order-1",
      currency: "usd",
      amountMinor: 2810,
      taxAmountMinor: 210,
      taxCalculationRef: "txc_example_001"
    };
    expect(extractStripeSessionTaxFacts(SESSION)).toEqual(expected);
    expect(extractStripeSessionTaxFacts(EVENT)).toEqual(expected);
  });

  it("accepts exact equality against a frozen stripe_tax snapshot", () => {
    expect(verifyStripeSessionEquality(SNAPSHOT, EVENT, "order-1")).toBeNull();
    expect(() => assertStripeSessionEquality(SNAPSHOT, EVENT, "order-1")).not.toThrow();
    expect(SNAPSHOT.taxTotal.amountMinor).toBe(210);
    expect(SNAPSHOT.taxCalculationRef).toBe("txc_example_001");
  });

  it("classifies tax amount, calculation ref, total, currency and order differences", () => {
    const taxDrift = asEvent({ ...SESSION, total_details: { amount_tax: 200 } });
    const refDrift = asEvent({
      ...SESSION,
      metadata: { ...SESSION.metadata, tax_calculation_ref: "txc_other" }
    });
    const totalDrift = asEvent({ ...SESSION, amount_total: 2800 });
    const currencyDrift = asEvent({ ...SESSION, currency: "eur" });
    const orderDrift = asEvent({
      ...SESSION,
      metadata: { ...SESSION.metadata, order_id: "order-2" }
    });
    const missingOrder = asEvent({
      ...SESSION,
      metadata: { tax_calculation_ref: "txc_example_001" }
    });

    expect(verifyStripeSessionEquality(SNAPSHOT, taxDrift)).toBe("amount_mismatch");
    expect(verifyStripeSessionEquality(SNAPSHOT, refDrift)).toBe("amount_mismatch");
    expect(verifyStripeSessionEquality(SNAPSHOT, totalDrift)).toBe("amount_mismatch");
    expect(verifyStripeSessionEquality(SNAPSHOT, currencyDrift)).toBe("currency_mismatch");
    expect(verifyStripeSessionEquality(SNAPSHOT, orderDrift, "order-1")).toBe("order_mismatch");
    expect(verifyStripeSessionEquality(SNAPSHOT, missingOrder)).toBe("order_mismatch");
    expect(SNAPSHOT.total.amountMinor).toBe(2810);
  });

  it("fails closed when stripe_tax session lacks tax amount or calculation ref", () => {
    const withoutTaxDetails = { ...SESSION, total_details: undefined };
    const withoutRef = { ...SESSION, metadata: { order_id: "order-1" } };
    expect(verifyStripeSessionEquality(SNAPSHOT, withoutTaxDetails, "order-1")).toBe(
      "amount_mismatch"
    );
    expect(verifyStripeSessionEquality(SNAPSHOT, withoutRef, "order-1")).toBe("amount_mismatch");
    try {
      assertStripeSessionEquality(SNAPSHOT, withoutRef, "order-1");
      throw new Error("Expected ContractRuleError(amount_mismatch)");
    } catch (err) {
      expect(err).toBeInstanceOf(ContractRuleError);
      expect((err as ContractRuleError).code).toBe("amount_mismatch");
    }
  });

  it("does not require Stripe Tax facts for a frozen manual snapshot", () => {
    const manualSession = {
      object: "checkout.session",
      livemode: false,
      id: "cs_manual_001",
      currency: "usd",
      amount_total: 3000,
      metadata: { order_id: "order-1" }
    };
    expect(
      verifyStripeSessionEquality(OrderPriceSnapshotFixture, manualSession, "order-1")
    ).toBeNull();
  });

  it("rejects malformed Stripe session payloads", () => {
    expect(() => extractStripeSessionTaxFacts({ object: "charge" })).toThrow(
      "Expected a Stripe Checkout Session"
    );
    expect(() => extractStripeSessionTaxFacts({ ...SESSION, amount_total: "2810" })).toThrow(
      "Invalid Stripe session amount_total"
    );
  });

  it("fails closed when session livemode is true or absent", () => {
    const withoutLivemode = {
      object: SESSION.object,
      id: SESSION.id,
      currency: SESSION.currency,
      amount_total: SESSION.amount_total,
      total_details: SESSION.total_details,
      metadata: SESSION.metadata
    };
    expectTaxConfigUnavailable(
      () => extractStripeSessionTaxFacts({ ...SESSION, livemode: true }),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => extractStripeSessionTaxFacts(withoutLivemode),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () =>
        verifyStripeSessionEquality(SNAPSHOT, asEvent({ ...SESSION, livemode: true }), "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => assertStripeSessionEquality(SNAPSHOT, asEvent(withoutLivemode), "order-1"),
      "livemode=false"
    );
  });

  it("covers the livemode fail-closed matrix across verify/assert and raw/event paths", () => {
    const liveSession = { ...SESSION, livemode: true };
    const missingLivemodeSession = {
      object: SESSION.object,
      id: SESSION.id,
      currency: SESSION.currency,
      amount_total: SESSION.amount_total,
      total_details: SESSION.total_details,
      metadata: SESSION.metadata
    };

    // verifyStripeSessionEquality x livemode true/absent x raw session/event wrapper
    expectTaxConfigUnavailable(
      () => verifyStripeSessionEquality(SNAPSHOT, liveSession, "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => verifyStripeSessionEquality(SNAPSHOT, missingLivemodeSession, "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => verifyStripeSessionEquality(SNAPSHOT, asEvent(liveSession), "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => verifyStripeSessionEquality(SNAPSHOT, asEvent(missingLivemodeSession), "order-1"),
      "livemode=false"
    );

    // assertStripeSessionEquality x livemode true/absent x raw session/event wrapper
    expectTaxConfigUnavailable(
      () => assertStripeSessionEquality(SNAPSHOT, liveSession, "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => assertStripeSessionEquality(SNAPSHOT, missingLivemodeSession, "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => assertStripeSessionEquality(SNAPSHOT, asEvent(liveSession), "order-1"),
      "livemode=false"
    );
    expectTaxConfigUnavailable(
      () => assertStripeSessionEquality(SNAPSHOT, asEvent(missingLivemodeSession), "order-1"),
      "livemode=false"
    );
  });

  it("rejects events whose type is not checkout.session.completed", () => {
    const expiredEvent = {
      object: "event",
      type: "checkout.session.expired",
      data: { object: SESSION }
    };
    const missingTypeEvent = { object: "event", data: { object: SESSION } };
    const wrongPayloadEvent = {
      object: "event",
      type: CHECKOUT_COMPLETED_EVENT_TYPE,
      data: { object: { ...SESSION, object: "charge" } }
    };

    expectTaxConfigUnavailable(() => extractStripeSessionTaxFacts(expiredEvent));
    expectTaxConfigUnavailable(() => extractStripeSessionTaxFacts(missingTypeEvent));
    expectTaxConfigUnavailable(() => extractStripeSessionTaxFacts(wrongPayloadEvent));
    expectTaxConfigUnavailable(() =>
      verifyStripeSessionEquality(SNAPSHOT, expiredEvent, "order-1")
    );
    expectTaxConfigUnavailable(() =>
      assertStripeSessionEquality(SNAPSHOT, missingTypeEvent, "order-1")
    );
  });
});
