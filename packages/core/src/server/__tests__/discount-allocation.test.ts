import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { OpaqueId } from "../../contracts/common.js";
import {
  CheckoutLineItemV2Schema,
  CONTRACT_VERSION_V1,
  CONTRACT_VERSION_V2,
  DISCOUNT_ALLOCATION_RULE_V2,
  TaxEstimateRequestSchema,
  TaxEstimateRequestV2Schema,
  type TaxEstimateRequest,
  type TaxEstimateRequestV2
} from "../../contracts/pricing.js";
import {
  OrderItemDiscountAllocationV2Schema,
  OrderItemSchema,
  OrderItemV2Schema,
  type OrderItem,
  type OrderItemV2
} from "../../contracts/order.js";
import {
  CheckoutLineItemV2Fixture,
  OrderItemV2Fixture,
  PriceQuoteFixture,
  TaxEstimateRequestV2Fixture
} from "../../contracts/fixtures/index.js";
import { ContractRuleError, roundBp } from "../rounding.js";
import {
  allocateDiscountMinor,
  assertDiscountAllocationInvariants,
  buildDiscountAllocationBundle,
  buildDiscountAllocationBundleFromCoupon,
  buildOrderItemV2,
  deriveCouponDiscount
} from "../discount-allocation.js";
import {
  buildStripeTaxQuote,
  buildStripeTaxQuoteV2,
  freezeOrderPriceSnapshot
} from "../pricing-rules.js";

const DESTINATION = { country: "US", state: "CA", postalCode: "94105" } as const;
const V = (n: number): OpaqueId => `variant-${n}`;
const LINES = (subtotals: readonly number[]) =>
  subtotals.map((lineSubtotalMinor, i) => ({
    variantId: V(i),
    lineSubtotalMinor,
    eligible: true
  }));

/**
 * Explicit frozen-v1 OrderItem sample mirroring OrderFixture.items[0].
 * Kept local so the exported fixture registry and its count stay untouched.
 */
const V1_ORDER_ITEM: OrderItem = {
  contractVersion: CONTRACT_VERSION_V1,
  variantId: "33333333-3333-4333-8333-333333333333",
  productId: "22222222-2222-4222-8222-222222222222",
  sku: "LUM-CANDLE-LAV-200",
  title: "Lavender Candle 200g",
  options: { scent: "lavender", size: "200g" },
  unitPrice: { amountMinor: 2400, currency: "USD" },
  quantity: 1,
  lineSubtotal: { amountMinor: 2400, currency: "USD" },
  discountAllocatedMinor: 0
};

function expectRuleError(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error(`Expected ContractRuleError(${code}) but no error was thrown`);
  } catch (err) {
    expect(err).toBeInstanceOf(ContractRuleError);
    expect((err as ContractRuleError).code).toBe(code);
  }
}

describe("contract v2 Hamilton discount allocation (BigInt, integer-only)", () => {
  it("conserves the full-order discount total and net subtotal", () => {
    const result = allocateDiscountMinor({ lines: LINES([1000, 1000, 1000]), discountMinor: 100 });
    expect(result.contractVersion).toBe(CONTRACT_VERSION_V2);
    expect(result.allocationRuleVersion).toBe(DISCOUNT_ALLOCATION_RULE_V2);
    expect(result.subtotalMinor).toBe(3000);
    expect(result.discountMinor).toBe(100);
    expect(result.netSubtotalMinor).toBe(2900);
    expect(result.lines.map((l) => l.discountAllocatedMinor)).toEqual([34, 33, 33]);
    expect(result.lines.map((l) => l.netLineSubtotal)).toEqual([966, 967, 967]);
    expect(result.lines.every((l) => l.participating)).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.lines)).toBe(true);
    expect(result.lines.every((l) => Object.isFrozen(l))).toBe(true);

    const distinct = allocateDiscountMinor({
      lines: LINES([1000, 2000, 3000]),
      discountMinor: 100
    });
    expect(distinct.lines.map((l) => l.discountAllocatedMinor)).toEqual([17, 33, 50]);
    expect(distinct.lines.map((l) => l.netLineSubtotal)).toEqual([983, 1967, 2950]);
  });

  it("uses exact BigInt products without float precision loss", () => {
    const big = 9_000_000_000;
    const result = allocateDiscountMinor({ lines: LINES([big, big]), discountMinor: big });
    expect(result.lines.map((l) => l.discountAllocatedMinor)).toEqual([big / 2, big / 2]);
    expect(result.lines.map((l) => l.netLineSubtotal)).toEqual([big / 2, big / 2]);
    expect(result.lines.reduce((s, l) => s + l.discountAllocatedMinor, 0)).toBe(big);
  });

  it("allocates 0 to non-participating lines for category-scoped discounts", () => {
    const lines = [
      { variantId: V(0), categoryId: "cat-b", lineSubtotalMinor: 1000 },
      { variantId: V(1), categoryId: "cat-a", lineSubtotalMinor: 1000 },
      { variantId: V(2), categoryId: "cat-a", lineSubtotalMinor: 1000 }
    ];
    const bundle = buildDiscountAllocationBundleFromCoupon({
      currency: "USD",
      lines,
      couponRule: {
        type: "fixed",
        amountMinor: 100,
        minSubtotalMinor: 0,
        appliesToCategories: ["cat-a"]
      },
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual([0, 50, 50]);
    expect(bundle.allocation.lines.map((l) => l.netLineSubtotal)).toEqual([1000, 950, 950]);
    expect(bundle.allocation.lines.map((l) => l.participating)).toEqual([false, true, true]);
  });

  it("keeps free_shipping out of merchandise discount D", () => {
    const lines = LINES([1000, 2000]);
    const derived = deriveCouponDiscount(lines, {
      type: "free_shipping",
      minSubtotalMinor: 0
    });
    expect(derived.discountMinor).toBe(0);
    expect(derived.eligible).toEqual([false, false]);

    const bundle = buildDiscountAllocationBundleFromCoupon({
      currency: "USD",
      lines,
      couponRule: { type: "free_shipping", minSubtotalMinor: 0 },
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(bundle.allocation.discountMinor).toBe(0);
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual([0, 0]);
    expect(bundle.taxEstimateRequestV2.shippingMinor).toBe(600);
    expect(bundle.taxEstimateRequestV2.discountMinor).toBe(0);
  });

  it("handles D=0 (with and without participating lines)", () => {
    const zero = allocateDiscountMinor({ lines: LINES([100, 200]), discountMinor: 0 });
    expect(zero.lines.map((l) => l.discountAllocatedMinor)).toEqual([0, 0]);
    expect(zero.lines.map((l) => l.netLineSubtotal)).toEqual([100, 200]);

    const none = allocateDiscountMinor({
      lines: LINES([100, 200]).map((l) => ({ ...l, eligible: false })),
      discountMinor: 0
    });
    expect(none.lines.map((l) => l.discountAllocatedMinor)).toEqual([0, 0]);
  });

  it("handles D=S with every net line 0", () => {
    const result = allocateDiscountMinor({ lines: LINES([1000, 2000]), discountMinor: 3000 });
    expect(result.lines.map((l) => l.discountAllocatedMinor)).toEqual([1000, 2000]);
    expect(result.lines.map((l) => l.netLineSubtotal)).toEqual([0, 0]);
    expect(result.netSubtotalMinor).toBe(0);
  });

  it("rejects D>S and negative D without silent truncation", () => {
    expectRuleError(
      () => allocateDiscountMinor({ lines: LINES([1000, 2000]), discountMinor: 3001 }),
      "COUPON_INVALID"
    );
    expectRuleError(
      () =>
        buildDiscountAllocationBundle({
          currency: "USD",
          lines: LINES([1000, 2000]),
          discountMinor: 3001,
          destination: DESTINATION,
          shippingMinor: 600,
          pricingConfigVersion: "pcv-v2"
        }),
      "COUPON_INVALID"
    );
    expectRuleError(
      () => allocateDiscountMinor({ lines: LINES([1000]), discountMinor: -1 }),
      "BAD_REQUEST"
    );
  });

  it("rejects D>0 when no eligible line has positive subtotal", () => {
    expectRuleError(
      () =>
        allocateDiscountMinor({
          lines: LINES([1000, 2000]).map((l) => ({ ...l, eligible: false })),
          discountMinor: 1
        }),
      "COUPON_NOT_APPLICABLE"
    );
    expectRuleError(
      () => allocateDiscountMinor({ lines: LINES([0, 0]), discountMinor: 1 }),
      "COUPON_NOT_APPLICABLE"
    );
  });

  it("breaks remainder ties by original line order ascending and preserves line order", () => {
    const result = allocateDiscountMinor({
      lines: LINES([1000, 1000, 1000, 1000]),
      discountMinor: 2
    });
    expect(result.lines.map((l) => l.lineIndex)).toEqual([0, 1, 2, 3]);
    expect(result.lines.map((l) => l.discountAllocatedMinor)).toEqual([1, 1, 0, 0]);
    expect(result.lines.map((l) => l.netLineSubtotal)).toEqual([999, 999, 1000, 1000]);
  });

  it("supports a single line", () => {
    expect(
      allocateDiscountMinor({ lines: LINES([1000]), discountMinor: 333 }).lines[0]
    ).toMatchObject({
      lineIndex: 0,
      lineSubtotalMinor: 1000,
      discountAllocatedMinor: 333,
      netLineSubtotal: 667
    });
    expect(
      allocateDiscountMinor({ lines: LINES([1000]), discountMinor: 1000 }).lines[0]?.netLineSubtotal
    ).toBe(0);
  });

  it("allows a net-zero line while keeping other lines untouched", () => {
    const result = allocateDiscountMinor({
      lines: [
        { ...LINES([1000, 500])[0]!, eligible: true },
        { ...LINES([1000, 500])[1]!, eligible: false }
      ],
      discountMinor: 1000
    });
    expect(result.lines.map((l) => l.discountAllocatedMinor)).toEqual([1000, 0]);
    expect(result.lines.map((l) => l.netLineSubtotal)).toEqual([0, 500]);
    expect(
      assertDiscountAllocationInvariants({
        lines: result.lines,
        subtotalMinor: 1500,
        discountMinor: 1000
      })
    ).toBeUndefined();
  });

  it("rejects inconsistent invariants via assertDiscountAllocationInvariants", () => {
    expectRuleError(
      () =>
        assertDiscountAllocationInvariants({
          lines: [{ lineSubtotalMinor: 1000, discountAllocatedMinor: 501, netLineSubtotal: 499 }],
          subtotalMinor: 1000,
          discountMinor: 500
        }),
      "BAD_REQUEST"
    );
    expectRuleError(
      () =>
        assertDiscountAllocationInvariants({
          lines: [{ lineSubtotalMinor: 1000, discountAllocatedMinor: 100, netLineSubtotal: 800 }],
          subtotalMinor: 1000,
          discountMinor: 100
        }),
      "BAD_REQUEST"
    );
    expectRuleError(
      () =>
        assertDiscountAllocationInvariants({
          lines: [{ lineSubtotalMinor: 1000, discountAllocatedMinor: 1200, netLineSubtotal: -200 }],
          subtotalMinor: 1000,
          discountMinor: 1200
        }),
      "BAD_REQUEST"
    );
  });

  it("computes percentage coupon D once with roundBp then allocates it", () => {
    const lines = LINES([1000, 1]);
    const derived = deriveCouponDiscount(lines, {
      type: "percentage",
      discountBp: 5000,
      minSubtotalMinor: 0,
      maxDiscountMinor: 500
    });
    expect(derived.discountMinor).toBe(Math.min(roundBp(1001, 5000), 500));
    expect(derived.discountMinor).toBe(500);

    const bundle = buildDiscountAllocationBundleFromCoupon({
      currency: "USD",
      lines,
      couponRule: {
        type: "percentage",
        discountBp: 5000,
        minSubtotalMinor: 0,
        maxDiscountMinor: 500
      },
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(bundle.allocation.discountMinor).toBe(500);
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual([500, 0]);
    expect(bundle.allocation.lines.map((l) => l.netLineSubtotal)).toEqual([500, 1]);
  });

  it("caps a fixed coupon at the eligible subtotal", () => {
    const derived = deriveCouponDiscount(LINES([400, 600]), {
      type: "fixed",
      amountMinor: 5000,
      minSubtotalMinor: 0
    });
    expect(derived.discountMinor).toBe(1000);
    const bundle = buildDiscountAllocationBundleFromCoupon({
      currency: "USD",
      lines: LINES([400, 600]),
      couponRule: { type: "fixed", amountMinor: 5000, minSubtotalMinor: 0 },
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual([400, 600]);
    expect(bundle.allocation.lines.map((l) => l.netLineSubtotal)).toEqual([0, 0]);
  });

  it("compares minSubtotalMinor with the whole-order subtotal, not eligible subtotal S (pinned current semantics)", () => {
    const lines = [
      { variantId: V(0), categoryId: "cat-a", lineSubtotalMinor: 1000 },
      { variantId: V(1), categoryId: "cat-b", lineSubtotalMinor: 1000 }
    ];
    const rule = {
      type: "percentage" as const,
      discountBp: 5000,
      minSubtotalMinor: 2000,
      maxDiscountMinor: 5000,
      appliesToCategories: ["cat-a"]
    };
    const derived = deriveCouponDiscount(lines, rule);
    expect(derived.eligible).toEqual([true, false]);
    expect(derived.eligibleSubtotalMinor).toBe(1000);
    expect(derived.discountMinor).toBe(500);
    expectRuleError(
      () => deriveCouponDiscount(lines, { ...rule, minSubtotalMinor: 2001 }),
      "COUPON_MIN_SUBTOTAL_NOT_MET"
    );

    const bundle = buildDiscountAllocationBundleFromCoupon({
      currency: "USD",
      lines,
      couponRule: rule,
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(bundle.allocation.discountMinor).toBe(500);
    expect(bundle.allocation.lines.map((l) => l.participating)).toEqual([true, false]);
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual([500, 0]);
    expect(bundle.allocation.lines.map((l) => l.netLineSubtotal)).toEqual([500, 1000]);
  });

  it("treats empty appliesToCategories as all lines eligible (pinned current semantics)", () => {
    const lines = [
      { variantId: V(0), categoryId: "cat-a", lineSubtotalMinor: 1000 },
      { variantId: V(1), lineSubtotalMinor: 1000 },
      { variantId: V(2), categoryId: "cat-z", lineSubtotalMinor: 500 }
    ];
    const rule = {
      type: "fixed" as const,
      amountMinor: 100,
      minSubtotalMinor: 0,
      appliesToCategories: []
    };
    const derived = deriveCouponDiscount(lines, rule);
    expect(derived.eligible).toEqual([true, true, true]);
    expect(derived.eligibleSubtotalMinor).toBe(2500);
    expect(derived.discountMinor).toBe(100);

    const bundle = buildDiscountAllocationBundleFromCoupon({
      currency: "USD",
      lines,
      couponRule: rule,
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(bundle.allocation.lines.map((l) => l.participating)).toEqual([true, true, true]);
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual([40, 40, 20]);
    expect(bundle.allocation.lines.map((l) => l.netLineSubtotal)).toEqual([960, 960, 480]);
  });
});

describe("contract v1/v2 separation and core-generated builder consistency", () => {
  const v1TaxRequest: TaxEstimateRequest = {
    currency: "USD",
    destination: DESTINATION,
    lines: [
      {
        variantId: V(0),
        quantity: 1,
        unitPrice: { amountMinor: 2400, currency: "USD" },
        lineSubtotal: { amountMinor: 2400, currency: "USD" }
      }
    ],
    subtotalMinor: 2400,
    discountMinor: 400,
    shippingMinor: 600,
    pricingConfigVersion: "pcv-1"
  };

  const baseItem = (variantId: OpaqueId, amountMinor: number) => ({
    variantId,
    productId: V1_ORDER_ITEM.productId,
    sku: V1_ORDER_ITEM.sku,
    title: V1_ORDER_ITEM.title,
    options: { ...V1_ORDER_ITEM.options },
    unitPrice: { ...V1_ORDER_ITEM.unitPrice },
    quantity: V1_ORDER_ITEM.quantity,
    lineSubtotal: { amountMinor, currency: "USD" as const }
  });

  it("rejects v1/v2 mixing at strict schema level and at compile time", () => {
    expect(TaxEstimateRequestSchema.safeParse(TaxEstimateRequestV2Fixture).success).toBe(false);
    expect(TaxEstimateRequestV2Schema.safeParse(v1TaxRequest).success).toBe(false);
    expect(OrderItemSchema.safeParse(OrderItemV2Fixture).success).toBe(false);
    expect(OrderItemSchema.safeParse(V1_ORDER_ITEM).success).toBe(true);
    expect(OrderItemV2Schema.safeParse(V1_ORDER_ITEM).success).toBe(false);
    expect(
      CheckoutLineItemV2Schema.safeParse({
        ...CheckoutLineItemV2Fixture,
        contractVersion: CONTRACT_VERSION_V1
      }).success
    ).toBe(false);
    expect(
      OrderItemSchema.safeParse({
        ...V1_ORDER_ITEM,
        contractVersion: CONTRACT_VERSION_V2
      }).success
    ).toBe(false);

    // @ts-expect-error contract-v2 tax request must not be assignable to frozen v1 type
    const v1FromV2: TaxEstimateRequest = TaxEstimateRequestV2Fixture;
    // @ts-expect-error frozen v1 tax request must not be assignable to contract-v2 type
    const v2FromV1: TaxEstimateRequestV2 = v1TaxRequest;
    // @ts-expect-error contract-v2 order item must not be assignable to frozen v1 type
    const itemV1FromV2: OrderItem = OrderItemV2Fixture;
    type IsAssignable<From, To> = [From] extends [To] ? true : false;
    const v1OrderItemNotAssignableToV2: IsAssignable<OrderItem, OrderItemV2> = false;
    expect(v1OrderItemNotAssignableToV2).toBe(false);
    expect([v1FromV2, v2FromV1, itemV1FromV2]).toHaveLength(3);

    const estimate = {
      currency: "USD" as const,
      taxAmountMinor: 210,
      taxBaseMinor: 2600,
      taxCalculationRef: "stripe_taxcalc_example_001"
    };
    expectRuleError(
      () =>
        buildStripeTaxQuote(estimate, TaxEstimateRequestV2Fixture as unknown as TaxEstimateRequest),
      "BAD_REQUEST"
    );
    expectRuleError(
      () => buildStripeTaxQuoteV2(estimate, v1TaxRequest as unknown as TaxEstimateRequestV2),
      "BAD_REQUEST"
    );
  });

  it("preserves v2 currency error codes for non-USD and malformed estimate currency", () => {
    const bundle = buildDiscountAllocationBundle({
      currency: "USD",
      lines: LINES([1000, 1000, 1000]),
      discountMinor: 100,
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    const request = bundle.taxEstimateRequestV2;
    const estimate = {
      currency: "USD" as const,
      taxAmountMinor: 210,
      taxBaseMinor: 2900 + 600,
      taxCalculationRef: "stripe_taxcalc_example_002"
    };
    expectRuleError(
      () => buildStripeTaxQuoteV2({ ...estimate, currency: "EUR" } as never, request),
      "CURRENCY_UNSUPPORTED"
    );
    expectRuleError(
      () =>
        buildStripeTaxQuoteV2(estimate, {
          ...request,
          currency: "EUR"
        } as unknown as TaxEstimateRequestV2),
      "CURRENCY_UNSUPPORTED"
    );
    const estimateWithoutCurrency: Record<string, unknown> = { ...estimate };
    delete estimateWithoutCurrency.currency;
    expectRuleError(
      () => buildStripeTaxQuoteV2(estimateWithoutCurrency as never, request),
      "TAX_CONFIG_UNAVAILABLE"
    );
    expectRuleError(
      () => buildStripeTaxQuoteV2({ ...estimate, currency: 840 } as never, request),
      "TAX_CONFIG_UNAVAILABLE"
    );
  });

  it("generates OrderItem, tax request and Checkout line fields from one frozen allocation", () => {
    const bundle = buildDiscountAllocationBundle({
      currency: "USD",
      lines: LINES([1000, 1000, 1000]),
      discountMinor: 100,
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    expect(Object.isFrozen(bundle)).toBe(true);
    expect(Object.isFrozen(bundle.taxEstimateRequestV2)).toBe(true);
    expect(TaxEstimateRequestV2Schema.safeParse(bundle.taxEstimateRequestV2).success).toBe(true);
    for (const line of bundle.checkoutLineItems) {
      expect(CheckoutLineItemV2Schema.safeParse(line).success).toBe(true);
    }
    for (const line of bundle.orderItemAllocations) {
      expect(OrderItemDiscountAllocationV2Schema.safeParse(line).success).toBe(true);
    }

    const expectedA = [34, 33, 33];
    const expectedN = [966, 967, 967];
    expect(bundle.allocation.lines.map((l) => l.discountAllocatedMinor)).toEqual(expectedA);
    expect(bundle.orderItemAllocations.map((l) => l.discountAllocatedMinor)).toEqual(expectedA);
    expect(bundle.taxEstimateRequestV2.lines.map((l) => l.discountAllocatedMinor)).toEqual(
      expectedA
    );
    expect(bundle.checkoutLineItems.map((l) => l.discountAllocatedMinor)).toEqual(expectedA);
    expect(bundle.orderItemAllocations.map((l) => l.netLineSubtotal)).toEqual(expectedN);
    expect(bundle.taxEstimateRequestV2.lines.map((l) => l.netLineSubtotal)).toEqual(expectedN);
    expect(bundle.checkoutLineItems.map((l) => l.netLineSubtotal)).toEqual(expectedN);

    const sumA = bundle.orderItemAllocations.reduce((s, l) => s + l.discountAllocatedMinor, 0);
    const sumN = bundle.orderItemAllocations.reduce((s, l) => s + l.netLineSubtotal, 0);
    expect(sumA).toBe(bundle.allocation.discountMinor);
    expect(sumN).toBe(bundle.allocation.subtotalMinor - bundle.allocation.discountMinor);
    expect(bundle.taxEstimateRequestV2.subtotalMinor).toBe(3000);
    expect(bundle.taxEstimateRequestV2.discountMinor).toBe(100);
    expect(bundle.taxEstimateRequestV2.shippingMinor).toBe(600);
    expect(bundle.checkoutLineItems.map((l) => l.lineIndex)).toEqual([0, 1, 2]);

    // Tampering with any single generated field fails strict validation.
    expect(
      TaxEstimateRequestV2Schema.safeParse({
        ...bundle.taxEstimateRequestV2,
        discountMinor: 101
      }).success
    ).toBe(false);
    expect(
      CheckoutLineItemV2Schema.safeParse({
        ...bundle.checkoutLineItems[0]!,
        netLineSubtotal: 999
      }).success
    ).toBe(false);
    expect(
      OrderItemDiscountAllocationV2Schema.safeParse({
        ...bundle.orderItemAllocations[0]!,
        discountAllocatedMinor: 35
      }).success
    ).toBe(false);

    const quote = buildStripeTaxQuoteV2(
      {
        currency: "USD",
        taxAmountMinor: 210,
        taxBaseMinor: 2900 + 600,
        taxCalculationRef: "stripe_taxcalc_example_002"
      },
      bundle.taxEstimateRequestV2
    );
    expect(quote.taxBaseMinor).toBe(3500);
    expect(quote.taxMode).toBe("stripe_tax");
    expect(Object.isFrozen(quote)).toBe(true);

    const orderItem = buildOrderItemV2(baseItem(V(0), 1000), bundle);
    expect(orderItem.discountAllocatedMinor).toBe(34);
    expect(orderItem.netLineSubtotal).toBe(966);
    expect(OrderItemV2Schema.safeParse(orderItem).success).toBe(true);
    expectRuleError(() => buildOrderItemV2(baseItem(V(99), 1000), bundle), "BAD_REQUEST");
    expectRuleError(() => buildOrderItemV2(baseItem(V(0), 2400), bundle), "BAD_REQUEST");
  });

  it("maps schema failures at public builder boundaries to ContractRuleError(BAD_REQUEST)", () => {
    const bundle = buildDiscountAllocationBundle({
      currency: "USD",
      lines: LINES([1000, 1000, 1000]),
      discountMinor: 100,
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    const cases: readonly [string, () => unknown][] = [
      [
        "buildOrderItemV2",
        () => buildOrderItemV2({ ...baseItem(V(0), 1000), quantity: 0 }, bundle)
      ],
      [
        "buildDiscountAllocationBundle",
        () =>
          buildDiscountAllocationBundle({
            currency: "USD",
            lines: LINES([1000]),
            discountMinor: 0,
            destination: DESTINATION,
            shippingMinor: 600,
            pricingConfigVersion: ""
          })
      ],
      [
        "deriveCouponDiscount",
        () =>
          deriveCouponDiscount(LINES([1000]), {
            type: "fixed",
            amountMinor: -1,
            minSubtotalMinor: 0
          } as never)
      ],
      [
        "freezeOrderPriceSnapshot (invalid quote)",
        () => freezeOrderPriceSnapshot({} as never, "2026-01-01T00:00:00.000Z")
      ],
      [
        "freezeOrderPriceSnapshot (invalid frozenAt)",
        () => freezeOrderPriceSnapshot(PriceQuoteFixture, "not-an-iso-timestamp" as never)
      ]
    ];
    for (const [label, fn] of cases) {
      let caught: unknown;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught, label).toBeInstanceOf(ContractRuleError);
      expect(caught, label).not.toBeInstanceOf(ZodError);
      expect((caught as ContractRuleError).code, label).toBe("BAD_REQUEST");
    }
  });

  it("deep-freezes every generated object and throws TypeError on nested tampering in strict mode", () => {
    const bundle = buildDiscountAllocationBundle({
      currency: "USD",
      lines: LINES([1000, 1000, 1000]),
      discountMinor: 100,
      destination: DESTINATION,
      shippingMinor: 600,
      pricingConfigVersion: "pcv-v2"
    });
    const base = baseItem(V(0), 1000);
    const orderItem = buildOrderItemV2(base, bundle);

    expect(Object.isFrozen(bundle)).toBe(true);
    expect(Object.isFrozen(bundle.allocation)).toBe(true);
    expect(Object.isFrozen(bundle.allocation.lines)).toBe(true);
    expect(bundle.allocation.lines.every((line) => Object.isFrozen(line))).toBe(true);
    expect(Object.isFrozen(bundle.orderItemAllocations)).toBe(true);
    for (const allocation of bundle.orderItemAllocations) {
      expect(Object.isFrozen(allocation)).toBe(true);
      expect(Object.isFrozen(allocation.lineSubtotal)).toBe(true);
    }
    expect(Object.isFrozen(bundle.taxEstimateRequestV2)).toBe(true);
    expect(Object.isFrozen(bundle.taxEstimateRequestV2.destination)).toBe(true);
    expect(Object.isFrozen(bundle.taxEstimateRequestV2.lines)).toBe(true);
    expect(bundle.taxEstimateRequestV2.lines.every((line) => Object.isFrozen(line))).toBe(true);
    expect(Object.isFrozen(bundle.checkoutLineItems)).toBe(true);
    for (const line of bundle.checkoutLineItems) {
      expect(Object.isFrozen(line)).toBe(true);
      expect(Object.isFrozen(line.lineSubtotal)).toBe(true);
    }

    expect(Object.isFrozen(orderItem)).toBe(true);
    expect(Object.isFrozen(orderItem.options)).toBe(true);
    expect(Object.isFrozen(orderItem.unitPrice)).toBe(true);
    expect(Object.isFrozen(orderItem.lineSubtotal)).toBe(true);
    expect(orderItem).not.toBe(base);
    expect(orderItem.options).not.toBe(base.options);
    expect(orderItem.unitPrice).not.toBe(base.unitPrice);
    expect(orderItem.lineSubtotal).not.toBe(base.lineSubtotal);
    expect(orderItem.lineSubtotal).not.toBe(bundle.orderItemAllocations[0]!.lineSubtotal);
    expect(bundle.taxEstimateRequestV2.lines[0]).not.toBe(bundle.allocation.lines[0]);
    expect(bundle.checkoutLineItems[0]).not.toBe(bundle.orderItemAllocations[0]);
    expect(bundle.checkoutLineItems[0]!.lineSubtotal).not.toBe(
      bundle.orderItemAllocations[0]!.lineSubtotal
    );
    expect(Object.isFrozen(base)).toBe(false);
    base.options.scent = "mutated-after-build";
    base.unitPrice.amountMinor = 1;
    expect(orderItem.options.scent).toBe("lavender");
    expect(orderItem.unitPrice.amountMinor).toBe(2400);

    const tamperCases: readonly [string, () => void][] = [
      ["bundle", () => Object.assign(bundle, { discountMinor: 101 })],
      ["bundle.allocation", () => Object.assign(bundle.allocation, { discountMinor: 101 })],
      [
        "bundle.allocation.lines[0]",
        () => Object.assign(bundle.allocation.lines[0]!, { netLineSubtotal: 999 })
      ],
      [
        "bundle.allocation.lines.push",
        () => (bundle.allocation.lines as unknown as unknown[]).push({})
      ],
      [
        "bundle.orderItemAllocations[0]",
        () => Object.assign(bundle.orderItemAllocations[0]!, { discountAllocatedMinor: 35 })
      ],
      [
        "bundle.orderItemAllocations[0].lineSubtotal",
        () => Object.assign(bundle.orderItemAllocations[0]!.lineSubtotal, { amountMinor: 1 })
      ],
      [
        "bundle.taxEstimateRequestV2.destination",
        () => Object.assign(bundle.taxEstimateRequestV2.destination, { postalCode: "00000" })
      ],
      [
        "bundle.taxEstimateRequestV2.lines[0]",
        () => Object.assign(bundle.taxEstimateRequestV2.lines[0]!, { discountAllocatedMinor: 35 })
      ],
      [
        "bundle.checkoutLineItems[0]",
        () => Object.assign(bundle.checkoutLineItems[0]!, { netLineSubtotal: 999 })
      ],
      [
        "bundle.checkoutLineItems[0].lineSubtotal",
        () => Object.assign(bundle.checkoutLineItems[0]!.lineSubtotal, { amountMinor: 1 })
      ],
      [
        "bundle.checkoutLineItems.push",
        () => (bundle.checkoutLineItems as unknown as unknown[]).push({})
      ],
      ["orderItem", () => Object.assign(orderItem, { sku: "TAMPERED" })],
      ["orderItem.options", () => Object.assign(orderItem.options, { scent: "tampered" })],
      ["orderItem.unitPrice", () => Object.assign(orderItem.unitPrice, { amountMinor: 1 })],
      ["orderItem.lineSubtotal", () => Object.assign(orderItem.lineSubtotal, { amountMinor: 1 })]
    ];
    for (const [label, tamper] of tamperCases) {
      expect(tamper, label).toThrow(TypeError);
    }
    expect(bundle.allocation.discountMinor).toBe(100);
    expect(bundle.orderItemAllocations[0]!.discountAllocatedMinor).toBe(34);
    expect(bundle.taxEstimateRequestV2.destination.postalCode).toBe("94105");
    expect(bundle.checkoutLineItems[0]!.netLineSubtotal).toBe(966);
    expect(orderItem.sku).toBe("LUM-CANDLE-LAV-200");
    expect(orderItem.options.scent).toBe("lavender");
    expect(orderItem.unitPrice.amountMinor).toBe(2400);
    expect(orderItem.lineSubtotal.amountMinor).toBe(1000);
  });
});
