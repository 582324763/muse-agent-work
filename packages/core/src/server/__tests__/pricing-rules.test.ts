import { describe, expect, it } from "vitest";
import { ExchangeRateStringSchema } from "../../contracts/common.js";
import {
  AdminUpdateExchangeRateInputSchema,
  AdminUpsertExchangeRateInputSchema
} from "../../contracts/exchange-rate.js";
import { AdminVersionedConfigPatchSchema } from "../../contracts/endpoints.js";
import { ContractRuleError } from "../rounding.js";
import { assertCouponUpdateInterval, assertMergedEffectiveInterval } from "../config-interval.js";
import { OrderPriceSnapshotSchema } from "../../contracts/order.js";
import {
  PriceQuoteSchema,
  TaxQuoteSchema,
  type PriceQuote,
  type TaxEstimateRequest,
  type TaxEstimateResult
} from "../../contracts/pricing.js";
import {
  OrderPriceSnapshotFixture,
  PriceQuoteFixture,
  ShippingRuleFixture,
  ShippingZoneFixture,
  TaxQuoteFixture,
  TaxRateRuleFixture,
  TaxSettingsFixture,
  ExchangeRateFixture
} from "../../contracts/fixtures/index.js";
import {
  convertForDisplay,
  parseExchangeRateDecimal,
  roundBp,
  roundHalfUpDiv
} from "../rounding.js";
import { decideWebhookOutcome } from "../state-machine.js";
import {
  assertPricingFormula,
  assertSingleTaxMode,
  assertSnapshotEquality,
  buildStripeTaxQuote,
  classifySnapshotMismatch,
  evaluateManualTax,
  evaluateShipping,
  freezeOrderPriceSnapshot,
  freeShippingProgress,
  selectActiveExchangeRate
} from "../pricing-rules.js";

const NOW = "2026-12-24T00:00:00.000Z";
const DESTINATION = { country: "US", state: "CA", postalCode: "94105" } as const;

describe("single rounding & display conversion", () => {
  it("uses half-up on integer division boundaries", () => {
    expect(roundHalfUpDiv(0n, 2n)).toBe(0n);
    expect(roundHalfUpDiv(1n, 2n)).toBe(1n);
    expect(roundHalfUpDiv(5n, 10n)).toBe(1n);
    expect(roundHalfUpDiv(15n, 10n)).toBe(2n);
    expect(roundBp(2400, 825)).toBe(198);
    expect(roundBp(3000, 825)).toBe(248);
    expect(() => roundBp(-1, 100)).toThrow();
  });

  it("converts display money with BigInt decimal rate and flags displayOnly", () => {
    const display = convertForDisplay(2400, "0.92000000", "EUR", "er-eur-v1");
    expect(display).toEqual({
      amountMinor: 2208,
      currency: "EUR",
      displayOnly: true,
      sourceAmountMinor: 2400,
      sourceCurrency: "USD",
      rateVersion: "er-eur-v1"
    });
    expect(convertForDisplay(100, "0.92500000", "EUR", "v2").amountMinor).toBe(93);
    expect(convertForDisplay(100, "0.92500000", "EUR", "v2").sourceCurrency).toBe("USD");
  });

  it("accepts 0 < rate for all fixed-point ranges and keeps 8-digit decimal alignment", () => {
    const accepted = ["0.92000000", "0.5", "0.00000001", "1", "1.0", "1.12345678", "12.34"];
    const rejected = [
      "0",
      "0.00000000",
      "0.0",
      "-0.92",
      "01.5",
      "00.5",
      "1.",
      ".5",
      "1.123456789",
      "0.000000001",
      "1e-2",
      " 0.92",
      "0.92 ",
      "0,92"
    ];
    for (const rate of accepted) {
      expect(ExchangeRateStringSchema.safeParse(rate).success).toBe(true);
      expect(
        AdminUpsertExchangeRateInputSchema.safeParse({
          quoteCurrency: "EUR",
          rate,
          source: "admin_manual_seed",
          effectiveFrom: NOW,
          version: "v1"
        }).success
      ).toBe(true);
    }
    for (const rate of rejected) {
      expect(ExchangeRateStringSchema.safeParse(rate).success).toBe(false);
    }
    expect(parseExchangeRateDecimal("0.92")).toEqual({
      numerator: 92_000_000n,
      denominator: 100_000_000n
    });
    expect(parseExchangeRateDecimal("0.00000001")).toEqual({
      numerator: 1n,
      denominator: 100_000_000n
    });
    expect(parseExchangeRateDecimal("1")).toEqual({
      numerator: 100_000_000n,
      denominator: 100_000_000n
    });
    expect(() => parseExchangeRateDecimal("0")).toThrow("Invalid exchange rate decimal string");
    expect(() => parseExchangeRateDecimal("1.123456789")).toThrow(
      "Invalid exchange rate decimal string"
    );
  });

  it("converts display amounts with half-up rounding at 0.925 and just below", () => {
    // 100 cents * 0.925 = 92.5 cents -> half-up 93
    expect(convertForDisplay(100, "0.925", "EUR", "v-half").amountMinor).toBe(93);
    expect(convertForDisplay(100, "0.92499999", "EUR", "v-below").amountMinor).toBe(92);
    expect(convertForDisplay(100, "1", "GBP", "v-one").amountMinor).toBe(100);
    expect(convertForDisplay(2400, "1.15000000", "GBP", "v-above").amountMinor).toBe(2760);
  });

  it("selects at most one active exchange rate by latest effectiveFrom then version", () => {
    expect(selectActiveExchangeRate([ExchangeRateFixture], NOW, "EUR")?.version).toBe("er-eur-v1");
    expect(selectActiveExchangeRate([ExchangeRateFixture], NOW, "GBP")).toBeNull();
    expect(
      selectActiveExchangeRate([{ ...ExchangeRateFixture, effectiveTo: NOW }], NOW, "EUR")
    ).toBeNull();
  });
});

describe("deterministic shipping & manual tax rules", () => {
  it("evaluates shipping and free shipping on post-discount merchandise subtotal", () => {
    const result = evaluateShipping({
      destination: DESTINATION,
      subtotalMinor: 2400,
      discountMinor: 0,
      zones: [ShippingZoneFixture],
      rules: [ShippingRuleFixture],
      now: NOW,
      configVersion: "pcv-1"
    });
    expect(result.option.price.amountMinor).toBe(600);
    expect(freeShippingProgress(6000, 1000, 5000)).toEqual({
      thresholdMinor: 5000,
      remainingMinor: 0,
      qualified: true
    });
    const qualified = evaluateShipping({
      destination: DESTINATION,
      subtotalMinor: 6000,
      discountMinor: 1000,
      zones: [ShippingZoneFixture],
      rules: [ShippingRuleFixture],
      now: NOW,
      configVersion: "pcv-1"
    });
    expect(qualified.option.price.amountMinor).toBe(0);
  });

  it("returns SHIPPING_UNAVAILABLE when no zone matches (never silent 0 shipping)", () => {
    expect(() =>
      evaluateShipping({
        destination: { country: "US", state: "NY", postalCode: "10001" },
        subtotalMinor: 2400,
        discountMinor: 0,
        zones: [{ ...ShippingZoneFixture, subdivisions: ["CA"] }],
        rules: [ShippingRuleFixture],
        now: NOW,
        configVersion: "pcv-1"
      })
    ).toThrow("SHIPPING_UNAVAILABLE");
  });

  it("computes manual tax on post-discount goods and optionally shipping, with single rounding", () => {
    const goodsOnly = evaluateManualTax({
      destination: DESTINATION,
      subtotalMinor: 3000,
      discountMinor: 500,
      shippingMinor: 600,
      rules: [{ ...TaxRateRuleFixture, rateBp: 825 }],
      now: NOW,
      configVersion: "pcv-1"
    });
    expect(goodsOnly.taxBaseMinor).toBe(2500);
    expect(goodsOnly.taxAmountMinor).toBe(206);

    const withShipping = evaluateManualTax({
      destination: DESTINATION,
      subtotalMinor: 3000,
      discountMinor: 500,
      shippingMinor: 600,
      rules: [{ ...TaxRateRuleFixture, rateBp: 825, appliesToShipping: true }],
      now: NOW,
      configVersion: "pcv-1"
    });
    expect(withShipping.taxBaseMinor).toBe(3100);
    expect(withShipping.taxAmountMinor).toBe(256);
  });

  it("requires explicit 0 rate config and rejects missing tax config", () => {
    expect(
      evaluateManualTax({
        destination: DESTINATION,
        subtotalMinor: 2400,
        discountMinor: 0,
        shippingMinor: 600,
        rules: [TaxRateRuleFixture],
        now: NOW,
        configVersion: "pcv-1"
      }).taxAmountMinor
    ).toBe(0);
    expect(() =>
      evaluateManualTax({
        destination: DESTINATION,
        subtotalMinor: 2400,
        discountMinor: 0,
        shippingMinor: 600,
        rules: [{ ...TaxRateRuleFixture, state: "NY" }],
        now: NOW,
        configVersion: "pcv-1"
      })
    ).toThrow("TAX_CONFIG_UNAVAILABLE");
  });

  it("enforces single tax mode: stripe_tax requires a taxCalculationRef before freezing", () => {
    expect(TaxQuoteFixture.taxMode).toBe("manual");
    expect(TaxSettingsFixture.mode).toBe("manual");
    expect(
      TaxQuoteSchema.safeParse({
        ...TaxQuoteFixture,
        taxMode: "stripe_tax",
        taxCalculationRef: null
      }).success
    ).toBe(false);
    expect(
      TaxQuoteSchema.safeParse({
        ...TaxQuoteFixture,
        taxMode: "stripe_tax",
        taxCalculationRef: "stripe_taxcalc_example_001",
        taxRuleId: null,
        taxRateBp: null
      }).success
    ).toBe(true);
    expect(
      TaxQuoteSchema.safeParse({ ...TaxQuoteFixture, taxCalculationRef: "stripe_taxcalc_manual" })
        .success
    ).toBe(false);
  });
});

describe("stripe_tax freeze, single mode and tax equality gate", () => {
  const request = {
    currency: "USD" as const,
    destination: DESTINATION,
    lines: PriceQuoteFixture.lines,
    subtotalMinor: 2400,
    discountMinor: 400,
    shippingMinor: 600,
    pricingConfigVersion: "pcv-stripe-1"
  };
  const estimate = {
    currency: "USD" as const,
    taxAmountMinor: 210,
    taxBaseMinor: 2600,
    taxCalculationRef: "stripe_taxcalc_example_001"
  };
  const stripePriceQuote: PriceQuote = {
    ...PriceQuoteFixture,
    discountTotal: { amountMinor: 400, currency: "USD" },
    taxTotal: { amountMinor: 210, currency: "USD" },
    total: { amountMinor: 2810, currency: "USD" },
    taxQuote: buildStripeTaxQuote(estimate, request),
    pricingConfigVersion: {
      ...PriceQuoteFixture.pricingConfigVersion,
      taxMode: "stripe_tax",
      taxRuleId: null,
      taxRuleVersion: null
    }
  };

  it("freezes a stripe_tax quote before Session creation and reconciles tax/ref/currency differences", () => {
    const expectTaxQuoteError = (fn: () => unknown, code: string): void => {
      try {
        fn();
        throw new Error(`Expected ContractRuleError(${code}) but no error was thrown`);
      } catch (err) {
        expect(err).toBeInstanceOf(ContractRuleError);
        expect((err as ContractRuleError).code).toBe(code);
      }
    };
    const taxQuote = stripePriceQuote.taxQuote;
    expect(Object.isFrozen(taxQuote)).toBe(true);
    expect(taxQuote).toEqual({
      currency: "USD",
      taxMode: "stripe_tax",
      taxBaseMinor: 2600,
      taxAmountMinor: 210,
      taxRuleId: null,
      taxRateBp: null,
      taxCalculationRef: estimate.taxCalculationRef,
      configVersion: "pcv-stripe-1"
    });
    expectTaxQuoteError(
      () =>
        buildStripeTaxQuote(
          { ...estimate, currency: "EUR" } as unknown as TaxEstimateResult,
          request
        ),
      "CURRENCY_UNSUPPORTED"
    );
    expectTaxQuoteError(
      () =>
        buildStripeTaxQuote(estimate, {
          ...request,
          currency: "EUR"
        } as unknown as TaxEstimateRequest),
      "CURRENCY_UNSUPPORTED"
    );
    expectTaxQuoteError(
      () =>
        buildStripeTaxQuote(estimate, {
          ...request,
          subtotalMinor: -1
        } as unknown as TaxEstimateRequest),
      "BAD_REQUEST"
    );
    expectTaxQuoteError(
      () => buildStripeTaxQuote({ ...estimate, taxBaseMinor: 2400 }, request),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectTaxQuoteError(
      () => buildStripeTaxQuote({ ...estimate, taxAmountMinor: -1 }, request),
      "TAX_CONFIG_UNAVAILABLE"
    );

    expect(PriceQuoteSchema.safeParse(stripePriceQuote).success).toBe(true);
    const snapshot = freezeOrderPriceSnapshot(stripePriceQuote, NOW);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(snapshot.taxMode).toBe("stripe_tax");
    expect(snapshot.taxTotal.amountMinor).toBe(210);
    expect(snapshot.taxCalculationRef).toBe(estimate.taxCalculationRef);

    const facts = {
      currency: "USD",
      amountMinor: 2810,
      orderId: "order-1",
      snapshotOrderId: "order-1",
      taxAmountMinor: 210,
      taxCalculationRef: estimate.taxCalculationRef
    };
    expect(classifySnapshotMismatch(snapshot, facts)).toBeNull();
    expect(classifySnapshotMismatch(snapshot, { ...facts, taxAmountMinor: 200 })).toBe(
      "amount_mismatch"
    );
    expect(
      classifySnapshotMismatch(snapshot, { ...facts, taxCalculationRef: "stripe_taxcalc_other" })
    ).toBe("amount_mismatch");
    expect(classifySnapshotMismatch(snapshot, { ...facts, currency: "EUR" })).toBe(
      "currency_mismatch"
    );
    expect(() => assertSnapshotEquality(snapshot, { ...facts, taxAmountMinor: 200 })).toThrow(
      "amount_mismatch"
    );
    const taxMismatchDecision = decideWebhookOutcome({
      event: {
        type: "checkout.session.completed",
        provider: "stripe",
        eventId: "evt_tax_mismatch",
        orderId: "order-1",
        providerCheckoutSessionId: "cs_example_001",
        providerPaymentId: "pi_example_001",
        amountMinor: 2810,
        currency: "USD",
        receivedAt: NOW
      },
      eventAlreadyRecorded: false,
      paymentAlreadyRecorded: false,
      refundAlreadyRecorded: false,
      orderStatus: "pending_payment",
      mismatch: classifySnapshotMismatch(snapshot, {
        ...facts,
        taxCalculationRef: "stripe_taxcalc_other"
      })
    });
    expect(taxMismatchDecision.outcome).toBe("reconciliation");
    expect(taxMismatchDecision.mismatchType).toBe("amount_mismatch");
    expect(snapshot.taxTotal.amountMinor).toBe(210);
    expect(snapshot.taxCalculationRef).toBe(estimate.taxCalculationRef);
  });

  it("preserves v1 currency error codes for non-USD and malformed estimate currency", () => {
    const expectTaxQuoteError = (fn: () => unknown, code: string): void => {
      try {
        fn();
        throw new Error(`Expected ContractRuleError(${code}) but no error was thrown`);
      } catch (err) {
        expect(err).toBeInstanceOf(ContractRuleError);
        expect((err as ContractRuleError).code).toBe(code);
      }
    };
    expectTaxQuoteError(
      () =>
        buildStripeTaxQuote(
          { ...estimate, currency: "EUR" } as unknown as TaxEstimateResult,
          request
        ),
      "CURRENCY_UNSUPPORTED"
    );
    expectTaxQuoteError(
      () =>
        buildStripeTaxQuote(estimate, {
          ...request,
          currency: "EUR"
        } as unknown as TaxEstimateRequest),
      "CURRENCY_UNSUPPORTED"
    );
    const estimateWithoutCurrency: Record<string, unknown> = { ...estimate };
    delete estimateWithoutCurrency.currency;
    expectTaxQuoteError(
      () => buildStripeTaxQuote(estimateWithoutCurrency as unknown as TaxEstimateResult, request),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectTaxQuoteError(
      () =>
        buildStripeTaxQuote(
          { ...estimate, currency: 840 } as unknown as TaxEstimateResult,
          request
        ),
      "TAX_CONFIG_UNAVAILABLE"
    );
  });

  it("rejects inconsistent tax mode / taxCalculationRef combinations at the freeze entry", () => {
    // pricingConfigVersion manual + taxQuote stripe_tax
    const manualConfigWithStripeTax = {
      ...stripePriceQuote,
      pricingConfigVersion: PriceQuoteFixture.pricingConfigVersion
    };
    expect(PriceQuoteSchema.safeParse(manualConfigWithStripeTax).success).toBe(false);
    expect(() => freezeOrderPriceSnapshot(manualConfigWithStripeTax, NOW)).toThrow();

    // stripe_tax config + taxCalculationRef null
    const stripeTaxWithoutRef = {
      ...stripePriceQuote,
      taxQuote: { ...stripePriceQuote.taxQuote, taxCalculationRef: null }
    };
    expect(PriceQuoteSchema.safeParse(stripeTaxWithoutRef).success).toBe(false);

    // manual config + taxCalculationRef non-null
    const manualWithRef = {
      ...PriceQuoteFixture,
      taxQuote: { ...TaxQuoteFixture, taxCalculationRef: "stripe_taxcalc_manual" }
    };
    expect(PriceQuoteSchema.safeParse(manualWithRef).success).toBe(false);

    // Snapshot schema closes the same cross-field invariants.
    expect(
      OrderPriceSnapshotSchema.safeParse({
        ...OrderPriceSnapshotFixture,
        taxMode: "stripe_tax",
        taxCalculationRef: null
      }).success
    ).toBe(false);
    expect(
      OrderPriceSnapshotSchema.safeParse({
        ...OrderPriceSnapshotFixture,
        taxCalculationRef: "stripe_taxcalc_manual"
      }).success
    ).toBe(false);
    expect(
      OrderPriceSnapshotSchema.safeParse({
        ...OrderPriceSnapshotFixture,
        pricingConfigVersion: {
          ...OrderPriceSnapshotFixture.pricingConfigVersion,
          taxMode: "stripe_tax"
        }
      }).success
    ).toBe(false);
    expect(
      OrderPriceSnapshotSchema.parse(freezeOrderPriceSnapshot(PriceQuoteFixture, NOW)).taxMode
    ).toBe("manual");
  });

  it("rejects enabling manual and stripe_tax simultaneously in one environment", () => {
    expect(() =>
      assertSingleTaxMode([
        TaxSettingsFixture,
        { ...TaxSettingsFixture, mode: "stripe_tax", version: "v2" }
      ])
    ).toThrow("TAX_CONFIG_UNAVAILABLE");
    expect(() => assertSingleTaxMode([{ ...TaxSettingsFixture, enabled: false }])).toThrow(
      "TAX_CONFIG_UNAVAILABLE"
    );
    expect(() => assertSingleTaxMode([TaxSettingsFixture])).not.toThrow();
  });
});

describe("formula, snapshot freeze and equality gate", () => {
  it("asserts subtotal + shipping + tax - discount = total and USD only", () => {
    expect(() =>
      assertPricingFormula({
        subtotalMinor: 2400,
        discountMinor: 0,
        shippingMinor: 600,
        taxMinor: 0,
        totalMinor: 3000,
        currency: "USD"
      })
    ).not.toThrow();
    expect(() =>
      assertPricingFormula({
        subtotalMinor: 2400,
        discountMinor: 0,
        shippingMinor: 600,
        taxMinor: 0,
        totalMinor: 3000,
        currency: "EUR"
      })
    ).toThrow("CURRENCY_UNSUPPORTED");
    expect(() =>
      assertPricingFormula({
        subtotalMinor: 2400,
        discountMinor: 5000,
        shippingMinor: 600,
        taxMinor: 0,
        totalMinor: -2000,
        currency: "USD"
      })
    ).toThrow();
  });

  it("freezes an immutable USD snapshot and rejects any external difference without rewriting it", () => {
    const snapshot = freezeOrderPriceSnapshot(PriceQuoteFixture, NOW);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(snapshot).toEqual(OrderPriceSnapshotFixture);

    const facts = {
      currency: "USD",
      amountMinor: 3000,
      orderId: "order-1",
      snapshotOrderId: "order-1"
    };
    expect(classifySnapshotMismatch(snapshot, facts)).toBeNull();
    expect(classifySnapshotMismatch(snapshot, { ...facts, amountMinor: 2900 })).toBe(
      "amount_mismatch"
    );
    expect(classifySnapshotMismatch(snapshot, { ...facts, currency: "EUR" })).toBe(
      "currency_mismatch"
    );
    expect(classifySnapshotMismatch(snapshot, { ...facts, orderId: "order-2" })).toBe(
      "order_mismatch"
    );
    expect(classifySnapshotMismatch(snapshot, { ...facts, alreadyPaid: true })).toBe(
      "duplicate_payment"
    );
    expect(() => assertSnapshotEquality(snapshot, { ...facts, amountMinor: 2900 })).toThrow(
      "amount_mismatch"
    );
    expect(snapshot.total.amountMinor).toBe(3000);
  });
});

describe("merged-interval PATCH validation with stable error codes", () => {
  const T0 = "2026-12-24T00:00:00.000Z";
  const T1 = "2026-12-24T01:00:00.000Z";

  function expectRuleError(fn: () => unknown, code: string): void {
    try {
      fn();
      throw new Error(`Expected ContractRuleError(${code}) but no error was thrown`);
    } catch (err) {
      expect(err).toBeInstanceOf(ContractRuleError);
      expect((err as ContractRuleError).code).toBe(code);
    }
  }

  it("rejects exchange/versioned config PATCH when effectiveTo <= existing effectiveFrom with VALIDATION_ERROR", () => {
    // DTOs alone cannot see the persisted effectiveFrom.
    expect(AdminUpdateExchangeRateInputSchema.safeParse({ effectiveTo: T0 }).success).toBe(true);
    expect(AdminVersionedConfigPatchSchema.safeParse({ effectiveTo: T0 }).success).toBe(true);

    expectRuleError(
      () =>
        assertMergedEffectiveInterval({ effectiveFrom: T0, effectiveTo: T1 }, { effectiveTo: T0 }),
      "VALIDATION_ERROR"
    );
    expectRuleError(
      () =>
        assertMergedEffectiveInterval(
          { effectiveFrom: T0, effectiveTo: null },
          { effectiveTo: T0 }
        ),
      "VALIDATION_ERROR"
    );
    expect(() =>
      assertMergedEffectiveInterval({ effectiveFrom: T0, effectiveTo: T1 }, { effectiveTo: null })
    ).not.toThrow();
  });

  it("rejects coupon PATCH that only changes startsAt or endsAt into reversal with COUPON_INVALID", () => {
    expectRuleError(
      () => assertCouponUpdateInterval({ startsAt: T0, endsAt: T1 }, { startsAt: T1 }),
      "COUPON_INVALID"
    );
    expectRuleError(
      () => assertCouponUpdateInterval({ startsAt: T0, endsAt: T1 }, { endsAt: T0 }),
      "COUPON_INVALID"
    );
    expect(() =>
      assertCouponUpdateInterval({ startsAt: T0, endsAt: T1 }, { startsAt: T0 })
    ).not.toThrow();
  });
});
