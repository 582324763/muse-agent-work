import type { IsoUtc } from "../contracts/common.js";
import { ContractRuleError } from "./rounding.js";

/**
 * Unified merged-interval validation for admin PATCH endpoints (T005 P1-4).
 * DTO schemas cannot see the persisted counterpart, so every service/route call site
 * handling coupon, exchange-rate or shipping/tax versioned PATCH MUST execute the
 * corresponding helper below with the persisted record before applying the patch.
 * Errors carry stable ERROR_CODES: COUPON_INVALID for coupons, VALIDATION_ERROR for config.
 */

export interface EffectiveInterval {
  effectiveFrom: IsoUtc;
  effectiveTo: IsoUtc | null;
}

export type EffectiveIntervalPatch = Partial<EffectiveInterval>;

/** Core invariant: merged start < end (end === null means open-ended). */
export function assertMergedWindow(
  windowStart: IsoUtc,
  windowEnd: IsoUtc | null,
  code: "VALIDATION_ERROR" | "COUPON_INVALID" = "VALIDATION_ERROR",
  fieldLabel = "effectiveFrom/effectiveTo"
): void {
  if (windowEnd !== null && !(windowStart < windowEnd)) {
    throw new ContractRuleError(code, `${fieldLabel} must preserve start < end after merged PATCH`);
  }
}

/**
 * Exchange-rate and shipping/tax versioned config PATCH: existing + patch interval check.
 * Call sites: PATCH_ADMIN_EXCHANGE_RATE, PATCH_ADMIN_SHIPPING_ZONE,
 * PATCH_ADMIN_SHIPPING_RULE, PATCH_ADMIN_TAX_RATE.
 */
export function assertMergedEffectiveInterval(
  existing: EffectiveInterval,
  patch: EffectiveIntervalPatch,
  code: "VALIDATION_ERROR" | "COUPON_INVALID" = "VALIDATION_ERROR"
): void {
  assertMergedWindow(
    patch.effectiveFrom ?? existing.effectiveFrom,
    patch.effectiveTo !== undefined ? patch.effectiveTo : existing.effectiveTo,
    code
  );
}

/** Coupon PATCH: existing + patch startsAt < endsAt with stable COUPON_INVALID rejection. */
export function assertCouponUpdateInterval(
  existing: { startsAt: IsoUtc; endsAt: IsoUtc },
  patch: { startsAt?: IsoUtc; endsAt?: IsoUtc }
): void {
  assertMergedWindow(
    patch.startsAt ?? existing.startsAt,
    patch.endsAt ?? existing.endsAt,
    "COUPON_INVALID",
    "startsAt/endsAt"
  );
}
