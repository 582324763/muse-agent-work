import { convertForDisplay } from "../rounding.js";
import { DomainError } from "./errors.js";

/**
 * Integer-only minor-unit money utilities for the en-US/USD soft-launch catalog.
 * No currency conversion, no floating-point arithmetic.
 */

export const SOFT_LAUNCH_CURRENCY = "USD" as const;
export const SOFT_LAUNCH_DISPLAY_RATE_VERSION = "USD" as const;

export function assertMinorAmount(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new DomainError("BAD_REQUEST", { message: "Amount must be a nonnegative safe integer." });
  }
  return amountMinor;
}

/** Exact integer multiplication; never uses JS binary floats. */
export function multiplyMinor(amountMinor: number, quantity: number): number {
  assertMinorAmount(amountMinor);
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new DomainError("BAD_REQUEST", { message: "Quantity must be a nonnegative integer." });
  }
  const product = BigInt(amountMinor) * BigInt(quantity);
  if (product > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new DomainError("BAD_REQUEST", { message: "Monetary value exceeds MAX_SAFE_INTEGER." });
  }
  return Number(product);
}

/** USD display-only wrapper (identity conversion via the single half-up rounding rule). */
export function usdDisplayMoney(amountMinor: number) {
  return convertForDisplay(
    assertMinorAmount(amountMinor),
    "1",
    SOFT_LAUNCH_CURRENCY,
    SOFT_LAUNCH_DISPLAY_RATE_VERSION
  );
}

/** Format integer cents as en-US USD text using BigInt/strings only (no toFixed / floats). */
export function formatUsdMinor(amountMinor: number): string {
  const cents = BigInt(assertMinorAmount(amountMinor));
  const whole = cents / 100n;
  const fraction = (cents % 100n).toString().padStart(2, "0");
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${grouped}.${fraction}`;
}
