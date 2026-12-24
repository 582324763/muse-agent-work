import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  CheckoutResultQuerySchema,
  CheckoutSessionRequestSchema,
  ENDPOINT_CONTRACTS,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  ErrorCodeSchema,
  FORBIDDEN_CLIENT_PRICE_FIELDS,
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyRequirementSchema,
  PriceQuoteSchema,
  SettlementCurrencySchema,
  DisplayMoneySchema,
  assertNoForbiddenPriceFields,
  createApiError,
  defaultErrorMessage,
  httpStatusForErrorCode,
  isRetryableErrorCode
} from "../../contracts/index.js";
import {
  validateAllFixtures,
  CheckoutSessionRequestFixture,
  PriceQuoteFixture
} from "../../contracts/fixtures/index.js";
import { AdminUpdateCouponInputSchema } from "../../contracts/coupon.js";
import { assertCouponUpdateInterval } from "../config-interval.js";
import { ContractRuleError } from "../rounding.js";
import {
  AdminUpsertShippingRuleInputSchema,
  AdminUpsertShippingZoneInputSchema,
  AdminUpsertTaxRateRuleInputSchema
} from "../../contracts/pricing.js";

describe("T005 contract registry & fixtures", () => {
  it("validates every co-located fixture against its zod schema", () => {
    expect(validateAllFixtures()).toEqual({ ok: true, count: 43 });
  });

  it("maps every ErrorCode to a fixed HTTP status and safe default message", () => {
    for (const code of ERROR_CODES) {
      expect(ErrorCodeSchema.safeParse(code).success).toBe(true);
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(httpStatusForErrorCode(code)).toBe(ERROR_HTTP_STATUS[code]);
      expect(defaultErrorMessage(code).length).toBeGreaterThan(0);
    }
    expect(createApiError("IDEMPOTENCY_IN_PROGRESS", "req_1").error.retryable).toBe(true);
    expect(isRetryableErrorCode("IDEMPOTENCY_IN_PROGRESS")).toBe(true);
    expect(ApiErrorSchema.safeParse(createApiError("BAD_REQUEST", "req_2")).success).toBe(true);
  });

  it("includes design.md §3.15 checkout field codes for W1 messageKey mapping", () => {
    const required = [
      "FORM_ERROR",
      "REQUIRED",
      "INVALID_EMAIL",
      "TOO_LONG",
      "INVALID_STATE",
      "INVALID_POSTAL_CODE",
      "INVALID_PHONE",
      "SHIPPING_UNAVAILABLE",
      "SESSION_CREATE_FAILED",
      "RATE_LIMITED",
      "PAYMENT_CANCELLED",
      "PAYMENT_FAILED"
    ] as const;
    for (const code of required) {
      expect(ERROR_CODES).toContain(code);
    }
  });

  it("defines unique method+path endpoint contracts with exact Idempotency-Key ownership", () => {
    const keys = ENDPOINT_CONTRACTS.map((e) => `${e.method} ${e.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    const checkout = ENDPOINT_CONTRACTS.find((e) => e.path === "/api/checkout/session");
    expect(checkout?.owner).toBe("W3");
    expect(checkout?.idempotencyKey).toBe("required");
    expect(IDEMPOTENCY_KEY_HEADER).toBe("Idempotency-Key");
    const webhook = ENDPOINT_CONTRACTS.find((e) => e.path === "/api/webhooks/stripe");
    expect(webhook?.owner).toBe("W3");
    expect(webhook?.idempotencyKey).toBe("forbidden");
    const adminShip = ENDPOINT_CONTRACTS.find((e) => e.path === "/api/admin/orders/[id]/ship");
    expect(adminShip?.owner).toBe("W4");
    expect(adminShip?.idempotencyKey).toBe("required");
    expect(ENDPOINT_CONTRACTS.some((e) => e.path === "/health")).toBe(false);
    for (const endpoint of ENDPOINT_CONTRACTS) {
      expect(IdempotencyRequirementSchema.safeParse(endpoint.idempotencyKey).success).toBe(true);
      if (endpoint.rateLimited) {
        expect(endpoint.errorCodes).toContain("RATE_LIMITED");
      }
      for (const code of endpoint.errorCodes) {
        expect(ERROR_CODES).toContain(code);
      }
    }
  });

  it("preserves effective interval validation on admin config write schemas", () => {
    const T0 = "2026-12-24T00:00:00.000Z";
    const T1 = "2026-12-24T01:00:00.000Z";
    const zone = {
      name: "US Standard",
      countries: ["US"],
      version: "v1",
      effectiveFrom: T0,
      effectiveTo: T1
    };
    const rule = {
      zoneId: "zone-1",
      code: "standard_us",
      fixedRateMinor: 600,
      version: "v1",
      effectiveFrom: T0,
      effectiveTo: T1
    };
    const taxRate = {
      country: "US",
      rateBp: 825,
      version: "v1",
      effectiveFrom: T0,
      effectiveTo: T1
    };
    expect(AdminUpsertShippingZoneInputSchema.safeParse(zone).success).toBe(true);
    expect(AdminUpsertShippingRuleInputSchema.safeParse(rule).success).toBe(true);
    expect(AdminUpsertTaxRateRuleInputSchema.safeParse(taxRate).success).toBe(true);
    expect(AdminUpsertShippingZoneInputSchema.safeParse({ ...zone, effectiveTo: T0 }).success).toBe(
      false
    );
    expect(AdminUpsertShippingRuleInputSchema.safeParse({ ...rule, effectiveTo: T0 }).success).toBe(
      false
    );
    expect(
      AdminUpsertTaxRateRuleInputSchema.safeParse({ ...taxRate, effectiveTo: T0 }).success
    ).toBe(false);
    expect(
      AdminUpsertShippingZoneInputSchema.safeParse({ ...zone, effectiveTo: null }).success
    ).toBe(true);

    expect(AdminUpdateCouponInputSchema.safeParse({ startsAt: T0, endsAt: T1 }).success).toBe(true);
    expect(AdminUpdateCouponInputSchema.safeParse({ startsAt: T1, endsAt: T0 }).success).toBe(
      false
    );
    for (const patch of [{ startsAt: T1 }, { endsAt: T0 }]) {
      expect(() => assertCouponUpdateInterval({ startsAt: T0, endsAt: T1 }, patch)).toThrowError(
        ContractRuleError
      );
      try {
        assertCouponUpdateInterval({ startsAt: T0, endsAt: T1 }, patch);
      } catch (err) {
        expect(err).toBeInstanceOf(ContractRuleError);
        expect((err as ContractRuleError).code).toBe("COUPON_INVALID");
      }
    }
    expect(() =>
      assertCouponUpdateInterval({ startsAt: T0, endsAt: T1 }, { startsAt: T0 })
    ).not.toThrow();
  });

  it("enforces USD-only settlement and display-only currency conversion", () => {
    expect(SettlementCurrencySchema.safeParse("USD").success).toBe(true);
    expect(SettlementCurrencySchema.safeParse("EUR").success).toBe(false);
    expect(SettlementCurrencySchema.safeParse("GBP").success).toBe(false);
    expect(
      DisplayMoneySchema.safeParse({
        amountMinor: 2208,
        currency: "EUR",
        displayOnly: true,
        sourceAmountMinor: 2400,
        sourceCurrency: "USD",
        rateVersion: "er-eur-v1"
      }).success
    ).toBe(true);
    expect(
      DisplayMoneySchema.safeParse({
        amountMinor: 2208,
        currency: "EUR",
        displayOnly: false,
        sourceAmountMinor: 2400,
        sourceCurrency: "USD",
        rateVersion: "er-eur-v1"
      }).success
    ).toBe(false);
    expect(PriceQuoteSchema.safeParse(PriceQuoteFixture).success).toBe(true);
  });

  it("rejects any client-supplied authoritative price/currency field", () => {
    for (const field of FORBIDDEN_CLIENT_PRICE_FIELDS) {
      expect(assertNoForbiddenPriceFields({ ...CheckoutSessionRequestFixture, [field]: 1 })).toBe(
        false
      );
    }
    expect(CheckoutSessionRequestSchema.safeParse(CheckoutSessionRequestFixture).success).toBe(
      true
    );
    expect(
      CheckoutSessionRequestSchema.safeParse({
        ...CheckoutSessionRequestFixture,
        unitPrice: 100,
        currency: "USD"
      }).success
    ).toBe(false);
  });

  it("rejects guest tokens in checkout request body and checkout result query (C-09)", () => {
    const orderId = "01010101-0101-4010-8010-101010101010";
    const guestToken = "synthetic-guest-token-value-0001";
    expect(
      CheckoutSessionRequestSchema.safeParse({ ...CheckoutSessionRequestFixture, guestToken })
        .success
    ).toBe(false);
    expect(CheckoutResultQuerySchema.safeParse({ orderId }).success).toBe(true);
    expect(CheckoutResultQuerySchema.safeParse({ orderId, guestToken }).success).toBe(false);
    expect(CheckoutResultQuerySchema.safeParse({}).success).toBe(false);
    const checkoutResult = ENDPOINT_CONTRACTS.find((e) => e.path === "/api/checkout/result");
    expect(checkoutResult?.auth).toBe("guest_token");
    expect(checkoutResult?.request).toBe(CheckoutResultQuerySchema);
    expect(checkoutResult?.notes).toContain("HttpOnly");
  });
});
