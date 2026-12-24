import { ZodError } from "zod";
import type { OpaqueId, SettlementCurrency } from "../contracts/common.js";
import { CouponRuleSchema, type CouponRule } from "../contracts/coupon.js";
import {
  OrderItemDiscountAllocationV2Schema,
  OrderItemV2Schema,
  type OrderItem,
  type OrderItemDiscountAllocationV2,
  type OrderItemV2
} from "../contracts/order.js";
import {
  CheckoutLineItemV2Schema,
  CONTRACT_VERSION_V2,
  DISCOUNT_ALLOCATION_RULE_V2,
  DiscountAllocatedLineV2Schema,
  TaxEstimateRequestV2Schema,
  type CheckoutLineItemV2,
  type DiscountAllocatedLineV2,
  type ShippingDestination,
  type TaxEstimateRequestV2
} from "../contracts/pricing.js";
import { ContractRuleError, roundBp } from "./rounding.js";

/**
 * Contract v2 discount allocation (Codex ruling e090345b, 2026-12-24).
 *
 * Single Hamilton / largest-remainder allocator over BigInt integer arithmetic:
 * L_i = line subtotal, D = merchandise discount total, E = participating lines,
 * S = sum(L_i for i in E), q_i = floor(D*L_i / S), r_i = (D*L_i) mod S,
 * A_i = q_i + (1 if in top R remainders else 0), N_i = L_i - A_i.
 * Ties on r_i are broken by original line order ascending.
 *
 * No second money rounding rule: percentage coupon total D is computed once with the existing
 * `roundBp` half-up function before allocation; allocation itself is exact integer distribution.
 * `free_shipping` only changes shipping and never contributes to D.
 */

export interface DiscountAllocationLineInput {
  variantId: OpaqueId;
  lineSubtotalMinor: number;
  /** Whether this line belongs to E (the participating line set). */
  eligible: boolean;
}

export interface DiscountAllocationInput {
  /** Merchandise lines in authoritative original order (never reordered by the tie-break). */
  lines: readonly DiscountAllocationLineInput[];
  /** Merchandise discount total D in USD minor units; free_shipping never contributes. */
  discountMinor: number;
}

export interface DiscountAllocationResult {
  readonly contractVersion: typeof CONTRACT_VERSION_V2;
  readonly allocationRuleVersion: typeof DISCOUNT_ALLOCATION_RULE_V2;
  readonly subtotalMinor: number;
  readonly discountMinor: number;
  readonly netSubtotalMinor: number;
  /** Original line order preserved; each item validated by DiscountAllocatedLineV2Schema. */
  readonly lines: readonly DiscountAllocatedLineV2[];
}

function assertNonNegativeSafeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ContractRuleError("BAD_REQUEST", `${label} must be a nonnegative safe integer`);
  }
}

function assertSafeMinor(value: bigint, label: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ContractRuleError("BAD_REQUEST", `${label} must be a nonnegative safe integer`);
  }
  return Number(value);
}

/**
 * Schema failures at public builder boundaries are contract rule errors, never raw ZodError.
 * This keeps every caller-facing code on the ContractRuleError("BAD_REQUEST") convention.
 */
function parseOrBadRequest<T>(label: string, parse: () => T): T {
  try {
    return parse();
  } catch (err) {
    if (err instanceof ZodError) {
      const detail = err.issues
        .map((issue) => {
          const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
          return `${path}: ${issue.message}`;
        })
        .join("; ");
      throw new ContractRuleError("BAD_REQUEST", `Invalid ${label}: ${detail}`);
    }
    throw err;
  }
}

/** Recursively freeze every reachable object so no nested generated field stays writable. */
function deepFreeze<T>(value: T, seen: WeakSet<object> = new WeakSet()): T {
  if (value === null || typeof value !== "object" || seen.has(value)) {
    return value;
  }
  seen.add(value);
  const record = value as unknown as Record<PropertyKey, unknown>;
  for (const key of Reflect.ownKeys(record)) {
    deepFreeze(record[key], seen);
  }
  return Object.freeze(value) as T;
}

/** Assert sum(A_i)=D, 0<=A_i<=L_i, N_i=L_i-A_i>=0 and sum(N_i)=subtotal-D. */
export function assertDiscountAllocationInvariants(input: {
  lines: readonly {
    lineSubtotalMinor: number;
    discountAllocatedMinor: number;
    netLineSubtotal: number;
  }[];
  subtotalMinor: number;
  discountMinor: number;
}): void {
  assertNonNegativeSafeInt(input.subtotalMinor, "subtotalMinor");
  assertNonNegativeSafeInt(input.discountMinor, "discountMinor");
  let sumL = 0n;
  let sumA = 0n;
  let sumN = 0n;
  for (const line of input.lines) {
    assertNonNegativeSafeInt(line.lineSubtotalMinor, "lineSubtotalMinor");
    assertNonNegativeSafeInt(line.discountAllocatedMinor, "discountAllocatedMinor");
    assertNonNegativeSafeInt(line.netLineSubtotal, "netLineSubtotal");
    const l = BigInt(line.lineSubtotalMinor);
    const a = BigInt(line.discountAllocatedMinor);
    const n = BigInt(line.netLineSubtotal);
    if (a > l || n < 0n || n !== l - a) {
      throw new ContractRuleError(
        "BAD_REQUEST",
        "Discount allocation must satisfy 0 <= A_i <= L_i and N_i = L_i - A_i >= 0"
      );
    }
    sumL += l;
    sumA += a;
    sumN += n;
  }
  if (sumL !== BigInt(input.subtotalMinor)) {
    throw new ContractRuleError("BAD_REQUEST", "sum(L_i) must equal subtotalMinor");
  }
  if (sumA !== BigInt(input.discountMinor)) {
    throw new ContractRuleError("BAD_REQUEST", "sum(A_i) must equal discountMinor");
  }
  if (sumN !== BigInt(input.subtotalMinor) - BigInt(input.discountMinor)) {
    throw new ContractRuleError("BAD_REQUEST", "sum(N_i) must equal subtotalMinor - discountMinor");
  }
}

/**
 * The single contract v2 discount allocation function (BigInt Hamilton largest remainder).
 * Rejects D > S and D > 0 with no positive eligible line; never silently truncates.
 */
export function allocateDiscountMinor(input: DiscountAllocationInput): DiscountAllocationResult {
  const { lines, discountMinor } = input;
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new ContractRuleError("BAD_REQUEST", "Discount allocation requires at least one line");
  }
  assertNonNegativeSafeInt(discountMinor, "discountMinor");

  const seen = new Set<string>();
  const subtotals: bigint[] = [];
  const eligibleIndexes: number[] = [];
  let subtotal = 0n;
  let S = 0n;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (typeof line.variantId !== "string" || line.variantId.length === 0) {
      throw new ContractRuleError("BAD_REQUEST", "Line variantId is required");
    }
    if (seen.has(line.variantId)) {
      throw new ContractRuleError(
        "BAD_REQUEST",
        "Duplicate variantId in discount allocation lines"
      );
    }
    seen.add(line.variantId);
    assertNonNegativeSafeInt(line.lineSubtotalMinor, "lineSubtotalMinor");
    const l = BigInt(line.lineSubtotalMinor);
    subtotals.push(l);
    subtotal += l;
    if (line.eligible) {
      eligibleIndexes.push(i);
      S += l;
    }
  }

  if (discountMinor > 0 && S === 0n) {
    throw new ContractRuleError(
      "COUPON_NOT_APPLICABLE",
      "No eligible line with positive subtotal for discountMinor > 0"
    );
  }
  if (BigInt(discountMinor) > S) {
    throw new ContractRuleError(
      "COUPON_INVALID",
      "discountMinor must not exceed eligible subtotal S"
    );
  }

  const D = BigInt(discountMinor);
  const allocations = new Array<bigint>(lines.length).fill(0n);
  const remainders = new Map<number, bigint>();

  if (D > 0n) {
    for (const i of eligibleIndexes) {
      const numerator = D * subtotals[i]!;
      allocations[i] = numerator / S;
      remainders.set(i, numerator % S);
    }
    let assigned = 0n;
    for (const a of allocations) assigned += a;
    const R = D - assigned;
    if (R < 0n || R >= BigInt(eligibleIndexes.length)) {
      throw new ContractRuleError("INTERNAL_ERROR", "Hamilton remainder out of range");
    }
    // Remainder tie-break: remainder descending, then original line index ascending.
    const ranked = [...eligibleIndexes].sort((a, b) => {
      const ra = remainders.get(a)!;
      const rb = remainders.get(b)!;
      if (ra !== rb) return ra > rb ? -1 : 1;
      return a - b;
    });
    for (let k = 0; k < Number(R); k++) {
      allocations[ranked[k]!]! += 1n;
    }
  }

  const resultLines: DiscountAllocatedLineV2[] = lines.map((line, i) => {
    const l = subtotals[i]!;
    const a = allocations[i]!;
    if (a > l) {
      throw new ContractRuleError("COUPON_INVALID", "Allocated discount exceeds line subtotal");
    }
    return parseOrBadRequest("discount allocated line", () =>
      DiscountAllocatedLineV2Schema.parse({
        lineIndex: i,
        variantId: line.variantId,
        lineSubtotalMinor: assertSafeMinor(l, "lineSubtotalMinor"),
        discountAllocatedMinor: assertSafeMinor(a, "discountAllocatedMinor"),
        netLineSubtotal: assertSafeMinor(l - a, "netLineSubtotal"),
        participating: line.eligible,
        allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2
      })
    );
  });

  const subtotalMinor = assertSafeMinor(subtotal, "subtotalMinor");
  assertDiscountAllocationInvariants({
    lines: resultLines,
    subtotalMinor,
    discountMinor
  });

  return deepFreeze({
    contractVersion: CONTRACT_VERSION_V2,
    allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
    subtotalMinor,
    discountMinor,
    netSubtotalMinor: subtotalMinor - discountMinor,
    lines: resultLines
  });
}

export interface CouponDiscountLineInput {
  variantId: OpaqueId;
  categoryId?: OpaqueId;
  lineSubtotalMinor: number;
}

export interface CouponDiscountResult {
  readonly discountMinor: number;
  readonly eligible: readonly boolean[];
  readonly eligibleSubtotalMinor: number;
}

/**
 * Derive the single merchandise discount total D from a CouponRule:
 * - `free_shipping`: D = 0, E = empty (shipping is handled separately);
 * - `fixed`: D = min(amountMinor, eligible subtotal S);
 * - `percentage`: D = min(roundBp(S, discountBp), maxDiscountMinor, S) — roundBp called once.
 * `appliesToCategories` limits E to lines whose categoryId is in the list; other lines get A_i = 0.
 *
 * Current contract-v2 semantics, pinned by explicit tests pending Codex's freeze ruling:
 * - `minSubtotalMinor` is compared with the whole-order merchandise subtotal of all lines
 *   (`allSubtotal`), NOT with the participating eligible subtotal S.
 * - `appliesToCategories: []` is treated the same as omitted: every line participates in E.
 */
export function deriveCouponDiscount(
  lines: readonly CouponDiscountLineInput[],
  couponRule: CouponRule
): CouponDiscountResult {
  const rule = parseOrBadRequest("coupon rule", () => CouponRuleSchema.parse(couponRule));
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new ContractRuleError("BAD_REQUEST", "Coupon discount requires at least one line");
  }
  const categories = rule.appliesToCategories;
  const eligible: boolean[] = [];
  let S = 0n;
  let allSubtotal = 0n;
  for (const line of lines) {
    assertNonNegativeSafeInt(line.lineSubtotalMinor, "lineSubtotalMinor");
    const l = BigInt(line.lineSubtotalMinor);
    allSubtotal += l;
    const hit =
      categories === undefined || categories.length === 0
        ? true
        : line.categoryId !== undefined && categories.includes(line.categoryId);
    eligible.push(hit);
    if (hit) S += l;
  }
  if (allSubtotal < BigInt(rule.minSubtotalMinor)) {
    throw new ContractRuleError("COUPON_MIN_SUBTOTAL_NOT_MET", "Coupon minimum subtotal not met");
  }
  const eligibleSubtotalMinor = assertSafeMinor(S, "eligibleSubtotalMinor");
  if (rule.type === "free_shipping") {
    return deepFreeze({
      discountMinor: 0,
      eligible: eligible.map(() => false),
      eligibleSubtotalMinor: 0
    });
  }
  let D: number;
  if (rule.type === "fixed") {
    D = Math.min(rule.amountMinor ?? 0, eligibleSubtotalMinor);
  } else {
    const raw = roundBp(eligibleSubtotalMinor, rule.discountBp ?? 0);
    D = Math.min(raw, rule.maxDiscountMinor ?? raw, eligibleSubtotalMinor);
  }
  return deepFreeze({
    discountMinor: D,
    eligible,
    eligibleSubtotalMinor
  });
}

export interface DiscountAllocationBundleInput {
  currency: SettlementCurrency;
  lines: readonly CouponDiscountLineInput[];
  /** Merchandise discount total D in USD minor units; pass 0 for free_shipping. */
  discountMinor: number;
  /** Optional explicit participant indexes; default: all lines participate. */
  eligibleLineIndexes?: readonly number[];
  destination: ShippingDestination;
  shippingMinor: number;
  pricingConfigVersion: string;
}

export interface DiscountAllocationBundle {
  readonly contractVersion: typeof CONTRACT_VERSION_V2;
  readonly allocationRuleVersion: typeof DISCOUNT_ALLOCATION_RULE_V2;
  readonly allocation: DiscountAllocationResult;
  /** Spread into OrderItem v2; validated by OrderItemDiscountAllocationV2Schema. */
  readonly orderItemAllocations: readonly OrderItemDiscountAllocationV2[];
  /** Single core-generated v2 tax request; validated by TaxEstimateRequestV2Schema. */
  readonly taxEstimateRequestV2: TaxEstimateRequestV2;
  /** Core-generated Checkout line items for W3 mapping; validated by CheckoutLineItemV2Schema. */
  readonly checkoutLineItems: readonly CheckoutLineItemV2[];
}

/**
 * The single core builder: every downstream artifact is derived from the same validated
 * allocation array and frozen, so callers cannot stitch inconsistent per-line values.
 */
export function buildDiscountAllocationBundle(
  input: DiscountAllocationBundleInput
): DiscountAllocationBundle {
  if (input.currency !== "USD") {
    throw new ContractRuleError("CURRENCY_UNSUPPORTED", "Authoritative pricing must be USD");
  }
  assertNonNegativeSafeInt(input.shippingMinor, "shippingMinor");
  const eligibleSet =
    input.eligibleLineIndexes === undefined ? null : new Set(input.eligibleLineIndexes);
  const allocation = allocateDiscountMinor({
    lines: input.lines.map((line, index) => ({
      variantId: line.variantId,
      lineSubtotalMinor: line.lineSubtotalMinor,
      eligible: eligibleSet === null ? true : eligibleSet.has(index)
    })),
    discountMinor: input.discountMinor
  });

  const orderItemAllocations = allocation.lines.map((line) =>
    parseOrBadRequest("order item allocation", () =>
      OrderItemDiscountAllocationV2Schema.parse({
        contractVersion: CONTRACT_VERSION_V2,
        allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
        variantId: line.variantId,
        lineSubtotal: { amountMinor: line.lineSubtotalMinor, currency: "USD" },
        discountAllocatedMinor: line.discountAllocatedMinor,
        netLineSubtotal: line.netLineSubtotal
      })
    )
  );
  const taxEstimateRequestV2 = parseOrBadRequest("tax estimate request v2", () =>
    TaxEstimateRequestV2Schema.parse({
      contractVersion: CONTRACT_VERSION_V2,
      allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
      currency: "USD",
      destination: input.destination,
      lines: allocation.lines,
      subtotalMinor: allocation.subtotalMinor,
      discountMinor: allocation.discountMinor,
      shippingMinor: input.shippingMinor,
      pricingConfigVersion: input.pricingConfigVersion
    })
  );
  const checkoutLineItems = allocation.lines.map((line) =>
    parseOrBadRequest("checkout line item v2", () =>
      CheckoutLineItemV2Schema.parse({
        contractVersion: CONTRACT_VERSION_V2,
        allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
        lineIndex: line.lineIndex,
        variantId: line.variantId,
        lineSubtotal: { amountMinor: line.lineSubtotalMinor, currency: "USD" },
        discountAllocatedMinor: line.discountAllocatedMinor,
        netLineSubtotal: line.netLineSubtotal
      })
    )
  );
  assertDiscountAllocationInvariants({
    lines: taxEstimateRequestV2.lines,
    subtotalMinor: taxEstimateRequestV2.subtotalMinor,
    discountMinor: taxEstimateRequestV2.discountMinor
  });

  return deepFreeze({
    contractVersion: CONTRACT_VERSION_V2,
    allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
    allocation,
    orderItemAllocations,
    taxEstimateRequestV2,
    checkoutLineItems
  });
}

/** Coupon-driven entry: derives D once (roundBp for percentage) then builds the whole bundle. */
export function buildDiscountAllocationBundleFromCoupon(
  input: Omit<DiscountAllocationBundleInput, "discountMinor" | "eligibleLineIndexes"> & {
    couponRule: CouponRule;
  }
): DiscountAllocationBundle {
  const derived = deriveCouponDiscount(input.lines, input.couponRule);
  const eligibleLineIndexes = derived.eligible.flatMap((hit, index) => (hit ? [index] : []));
  return buildDiscountAllocationBundle({
    currency: input.currency,
    lines: input.lines,
    discountMinor: derived.discountMinor,
    eligibleLineIndexes,
    destination: input.destination,
    shippingMinor: input.shippingMinor,
    pricingConfigVersion: input.pricingConfigVersion
  });
}

/** Attach a core-generated bundle's allocation to an OrderItem v2 without manual stitching. */
export function buildOrderItemV2(
  base: Omit<OrderItem, "contractVersion" | "discountAllocatedMinor">,
  bundle: DiscountAllocationBundle
): OrderItemV2 {
  const allocated = bundle.orderItemAllocations.find((item) => item.variantId === base.variantId);
  if (!allocated) {
    throw new ContractRuleError(
      "BAD_REQUEST",
      "Order item variantId not present in allocation bundle"
    );
  }
  const parsed = parseOrBadRequest("order item v2", () =>
    OrderItemV2Schema.parse({
      ...base,
      contractVersion: CONTRACT_VERSION_V2,
      allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
      discountAllocatedMinor: allocated.discountAllocatedMinor,
      netLineSubtotal: allocated.netLineSubtotal
    })
  );
  return deepFreeze(parsed);
}
