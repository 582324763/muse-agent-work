import {
  OrderPriceSnapshotSchema,
  type MismatchType,
  type OrderPriceSnapshot
} from "@lumora/core/contracts";
import {
  ContractRuleError,
  assertSnapshotEquality,
  classifySnapshotMismatch,
  type ExternalPaymentFacts
} from "@lumora/core/server";

/**
 * Raw Stripe Checkout Session -> core ExternalPaymentFacts equality gate (T303, ADR §5.6.1/§5.7.5).
 * W3 never rewrites frozen amounts: any tax amount, tax calculation reference, currency or
 * order-id difference is classified via core and routed to PaymentReconciliationCase by T302.
 */

export const CHECKOUT_COMPLETED_EVENT_TYPE = "checkout.session.completed" as const;

export interface StripeSessionTaxFacts {
  sessionId: string;
  orderId: string | null;
  currency: string;
  amountMinor: number;
  taxAmountMinor: number | null;
  taxCalculationRef: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", `Invalid Stripe session ${field}`);
  }
  return value.trim();
}

function assertNonNegativeMinor(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", `Invalid Stripe session ${field}`);
  }
  return value;
}

function assertCheckoutSession(session: unknown): Record<string, unknown> {
  if (!isRecord(session) || session.object !== "checkout.session") {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Expected a Stripe Checkout Session");
  }
  if (session.livemode !== false) {
    throw new ContractRuleError(
      "TAX_CONFIG_UNAVAILABLE",
      "Stripe Checkout Session must be test-mode (livemode=false)"
    );
  }
  return session;
}

function extractSessionObject(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) {
    throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid Stripe session payload");
  }
  if (raw.object === "event") {
    if (raw.type !== CHECKOUT_COMPLETED_EVENT_TYPE) {
      throw new ContractRuleError(
        "TAX_CONFIG_UNAVAILABLE",
        "Only checkout.session.completed events are accepted for equality extraction"
      );
    }
    if (!isRecord(raw.data)) {
      throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid Stripe event data");
    }
    return assertCheckoutSession(raw.data.object);
  }
  return assertCheckoutSession(raw);
}

/** Extract external tax facts from a raw Checkout Session or a checkout.session.completed event. */
export function extractStripeSessionTaxFacts(raw: unknown): StripeSessionTaxFacts {
  const session = extractSessionObject(raw);
  const sessionId = assertString(session.id, "id", 200);
  const currency = assertString(session.currency, "currency", 16);
  const amountMinor = assertNonNegativeMinor(session.amount_total, "amount_total");

  let taxAmountMinor: number | null = null;
  if (session.total_details !== undefined) {
    if (!isRecord(session.total_details)) {
      throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid Stripe total_details");
    }
    if (session.total_details.amount_tax !== undefined) {
      taxAmountMinor = assertNonNegativeMinor(session.total_details.amount_tax, "amount_tax");
    }
  }

  let orderId: string | null = null;
  let taxCalculationRef: string | null = null;
  if (session.metadata !== undefined) {
    if (!isRecord(session.metadata)) {
      throw new ContractRuleError("TAX_CONFIG_UNAVAILABLE", "Invalid Stripe metadata");
    }
    if (session.metadata.order_id !== undefined && session.metadata.order_id !== null) {
      orderId = assertString(session.metadata.order_id, "metadata.order_id", 64);
    }
    if (
      session.metadata.tax_calculation_ref !== undefined &&
      session.metadata.tax_calculation_ref !== null
    ) {
      taxCalculationRef = assertString(
        session.metadata.tax_calculation_ref,
        "metadata.tax_calculation_ref",
        200
      );
    }
  }

  return {
    sessionId,
    orderId,
    currency,
    amountMinor,
    taxAmountMinor,
    taxCalculationRef
  };
}

function buildEqualityInput(
  snapshot: OrderPriceSnapshot,
  rawSessionOrEvent: unknown,
  expectedOrderId?: string
): { snapshot: OrderPriceSnapshot; facts: ExternalPaymentFacts } {
  const snap = OrderPriceSnapshotSchema.parse(snapshot);
  const session = extractStripeSessionTaxFacts(rawSessionOrEvent);
  const facts: ExternalPaymentFacts = {
    // Stripe reports lowercase "usd"; core requires uppercase settlement currency so
    // any non-USD currency is preserved and flagged as currency_mismatch by core.
    currency: session.currency.toUpperCase(),
    amountMinor: session.amountMinor,
    orderId: session.orderId,
    ...(expectedOrderId !== undefined ? { snapshotOrderId: expectedOrderId } : {}),
    ...(session.taxAmountMinor !== null ? { taxAmountMinor: session.taxAmountMinor } : {}),
    ...(session.taxCalculationRef !== null ? { taxCalculationRef: session.taxCalculationRef } : {})
  };
  return { snapshot: snap, facts };
}

/** Classify a Stripe Session against a frozen snapshot; null means exact equality. */
export function verifyStripeSessionEquality(
  snapshot: OrderPriceSnapshot,
  rawSessionOrEvent: unknown,
  expectedOrderId?: string
): MismatchType | null {
  const { snapshot: snap, facts } = buildEqualityInput(
    snapshot,
    rawSessionOrEvent,
    expectedOrderId
  );
  if (
    snap.taxMode === "stripe_tax" &&
    (facts.taxAmountMinor === undefined || facts.taxCalculationRef === undefined)
  ) {
    // Missing external tax facts cannot prove equality; fail closed to reconciliation.
    return "amount_mismatch";
  }
  return classifySnapshotMismatch(snap, facts);
}

/** Assert equality via core's gate; throws ContractRuleError(mismatchType) on any difference. */
export function assertStripeSessionEquality(
  snapshot: OrderPriceSnapshot,
  rawSessionOrEvent: unknown,
  expectedOrderId?: string
): void {
  const { snapshot: snap, facts } = buildEqualityInput(
    snapshot,
    rawSessionOrEvent,
    expectedOrderId
  );
  if (
    snap.taxMode === "stripe_tax" &&
    (facts.taxAmountMinor === undefined || facts.taxCalculationRef === undefined)
  ) {
    throw new ContractRuleError(
      "amount_mismatch",
      "Stripe Tax session missing amount_tax or tax_calculation_ref"
    );
  }
  assertSnapshotEquality(snap, facts);
}
