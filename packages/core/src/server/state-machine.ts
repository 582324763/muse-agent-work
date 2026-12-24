import { z } from "zod";
import type { OrderPriceSnapshot, OrderStatus } from "../contracts/order.js";
import type { MismatchType, NormalizedWebhookEvent } from "../contracts/payment.js";
import { classifySnapshotMismatch, type ExternalPaymentFacts } from "./pricing-rules.js";
import { ContractRuleError } from "./rounding.js";

/**
 * Order / payment / refund state machine and Webhook decision table (ADR §5.3, §5.6.4, §5.7.4).
 * Immutable-snapshot rule: no transition ever rewrites OrderPriceSnapshot monetary fields;
 * confirmed paid state is never demoted to pending_payment or cancelled.
 */

export const OrderDomainEventSchema = z.enum([
  "PAYMENT_SUCCEEDED",
  "PAYMENT_FAILED",
  "SESSION_EXPIRED",
  "TIMEOUT",
  "EXPLICIT_CANCEL",
  "ADMIN_SHIP",
  "REFUND_PARTIAL",
  "REFUND_FULL"
]);
export type OrderDomainEvent = z.infer<typeof OrderDomainEventSchema>;

export interface TransitionRule {
  readonly from: OrderStatus;
  readonly event: OrderDomainEvent;
  readonly to: OrderStatus | null;
  readonly sideEffects: readonly string[];
}

export const ORDER_TRANSITIONS: readonly TransitionRule[] = [
  {
    from: "pending_payment",
    event: "PAYMENT_SUCCEEDED",
    to: "paid",
    sideEffects: [
      "record_payment_paid",
      "commit_inventory_reservation",
      "redeem_coupon",
      "write_confirmation_email_outbox",
      "append_order_event"
    ]
  },
  {
    from: "pending_payment",
    event: "PAYMENT_FAILED",
    to: "pending_payment",
    sideEffects: ["record_failed_payment_attempt"]
  },
  {
    from: "pending_payment",
    event: "SESSION_EXPIRED",
    to: "cancelled",
    sideEffects: [
      "close_checkout_session",
      "release_inventory",
      "release_coupon",
      "append_order_event"
    ]
  },
  {
    from: "pending_payment",
    event: "TIMEOUT",
    to: "cancelled",
    sideEffects: [
      "close_checkout_session",
      "release_inventory",
      "release_coupon",
      "append_order_event"
    ]
  },
  {
    from: "pending_payment",
    event: "EXPLICIT_CANCEL",
    to: "cancelled",
    sideEffects: ["release_inventory", "release_coupon", "append_order_event"]
  },
  {
    from: "paid",
    event: "ADMIN_SHIP",
    to: "shipped",
    sideEffects: [
      "write_shipment",
      "write_shipped_email_outbox",
      "write_audit_log",
      "append_order_event"
    ]
  },
  {
    from: "paid",
    event: "REFUND_PARTIAL",
    to: "paid",
    sideEffects: ["append_refund", "mark_payment_partially_refunded", "write_refund_email_outbox"]
  },
  {
    from: "shipped",
    event: "REFUND_PARTIAL",
    to: "shipped",
    sideEffects: ["append_refund", "mark_payment_partially_refunded", "write_refund_email_outbox"]
  },
  {
    from: "paid",
    event: "REFUND_FULL",
    to: "refunded",
    sideEffects: [
      "append_refund",
      "mark_payment_refunded",
      "write_refund_email_outbox",
      "append_order_event"
    ]
  },
  {
    from: "shipped",
    event: "REFUND_FULL",
    to: "refunded",
    sideEffects: [
      "append_refund",
      "mark_payment_refunded",
      "write_refund_email_outbox",
      "append_order_event"
    ]
  }
];

export function findTransition(
  from: OrderStatus,
  event: OrderDomainEvent
): TransitionRule | undefined {
  return ORDER_TRANSITIONS.find((t) => t.from === from && t.event === event);
}

export function nextOrderStatus(from: OrderStatus, event: OrderDomainEvent): OrderStatus | null {
  const rule = findTransition(from, event);
  if (!rule) return null;
  return rule.to;
}

export function assertOrderTransition(from: OrderStatus, event: OrderDomainEvent): TransitionRule {
  const rule = findTransition(from, event);
  if (!rule) {
    throw new ContractRuleError("ORDER_STATE_CONFLICT", `Illegal transition ${from} + ${event}`);
  }
  return rule;
}

export type WebhookOutcome = "process" | "duplicate_noop" | "reconciliation" | "ignore";

export interface WebhookDecision {
  readonly outcome: WebhookOutcome;
  readonly mismatchType?: MismatchType;
  readonly reason: string;
}

export interface WebhookDecisionInput {
  readonly event: NormalizedWebhookEvent;
  /** Layer 1: (provider, eventId) already persisted. */
  readonly eventAlreadyRecorded: boolean;
  /** Layer 2: (provider, providerPaymentId) already has a paid payment fact. */
  readonly paymentAlreadyRecorded: boolean;
  /** Refund business dedupe: (provider, providerRefundId) already recorded. */
  readonly refundAlreadyRecorded: boolean;
  readonly orderStatus: OrderStatus | null;
  /** From classifySnapshotMismatch / cumulative refund checks; null means equality. */
  readonly mismatch: MismatchType | null;
}

/** Build external payment facts from a normalized event DTO for the equality gate. */
export function externalFactsFromWebhookEvent(
  event: NormalizedWebhookEvent,
  snapshotOrderId?: string
): ExternalPaymentFacts | null {
  if (event.type === "checkout.session.completed" || event.type === "payment_intent.succeeded") {
    return {
      currency: event.currency,
      amountMinor: event.amountMinor,
      orderId: event.orderId,
      ...(snapshotOrderId !== undefined ? { snapshotOrderId } : {}),
      providerPaymentId: event.providerPaymentId
    };
  }
  if (event.type === "charge.refunded") {
    return {
      currency: event.currency,
      amountMinor: event.refundAmountMinor,
      orderId: event.orderId,
      ...(snapshotOrderId !== undefined ? { snapshotOrderId } : {}),
      ...(event.providerPaymentId !== undefined
        ? { providerPaymentId: event.providerPaymentId }
        : {})
    };
  }
  return null;
}

/**
 * Pre-state-machine snapshot equality classification required by `processWebhookEvent`
 * (ADR §5.6.2, §5.7.4): non-USD and amount/order differences become `currency_mismatch` /
 * `amount_mismatch` / `order_mismatch` and are routed to reconciliation without mutations.
 * Refund events use cumulative paid/refund checks in the service instead of snapshot-total equality.
 */
export function classifyWebhookEventMismatch(
  snapshot: OrderPriceSnapshot,
  event: NormalizedWebhookEvent,
  snapshotOrderId?: string
): MismatchType | null {
  if (event.type === "charge.refunded") {
    return event.currency !== "USD" || snapshot.currency !== "USD" ? "currency_mismatch" : null;
  }
  const facts = externalFactsFromWebhookEvent(event, snapshotOrderId);
  if (!facts) return null;
  return classifySnapshotMismatch(snapshot, facts);
}

/**
 * Pure Webhook decision function consumed by W3 T302 and tested in T005.
 * Any mismatch or late/duplicate payment produces reconciliation, never a snapshot update.
 */
export function decideWebhookOutcome(input: WebhookDecisionInput): WebhookDecision {
  const { event, orderStatus, mismatch } = input;

  if (event.type === "unknown") {
    return { outcome: "ignore", reason: "Unknown event type: signature verified, safe no-op" };
  }
  if (input.eventAlreadyRecorded) {
    return {
      outcome: "duplicate_noop",
      reason: "Event-level dedupe: (provider, eventId) already seen"
    };
  }
  if (event.type === "payment_intent.succeeded") {
    return {
      outcome: "duplicate_noop",
      reason: "Unsubscribed compatibility event; cross-event same-payment dedupe no-op"
    };
  }

  if (event.type === "checkout.session.completed") {
    if (mismatch) {
      return {
        outcome: "reconciliation",
        mismatchType: mismatch,
        reason: "Snapshot equality check failed"
      };
    }
    if (orderStatus === "cancelled") {
      return {
        outcome: "reconciliation",
        mismatchType: "late_payment",
        reason: "Payment arrived after cancellation"
      };
    }
    if (orderStatus === null) {
      return { outcome: "reconciliation", mismatchType: "unmatched", reason: "Order not found" };
    }
    if (input.paymentAlreadyRecorded) {
      return { outcome: "duplicate_noop", reason: "Cross-event same-payment dedupe" };
    }
    if (orderStatus !== "pending_payment") {
      return {
        outcome: "reconciliation",
        mismatchType: "duplicate_payment",
        reason: "Order already confirmed"
      };
    }
    return { outcome: "process", reason: "Equality verified; first business payment fact" };
  }

  if (event.type === "payment_intent.payment_failed") {
    if (orderStatus === null) {
      return {
        outcome: "reconciliation",
        mismatchType: "unmatched",
        reason: "Failed payment for unknown order"
      };
    }
    if (orderStatus !== "pending_payment") {
      return { outcome: "duplicate_noop", reason: "Late failure must not demote confirmed order" };
    }
    return { outcome: "process", reason: "Record failed attempt only; keep pending_payment" };
  }

  if (event.type === "checkout.session.expired") {
    if (orderStatus === null) {
      return { outcome: "ignore", reason: "Expired session for unknown order" };
    }
    if (orderStatus !== "pending_payment") {
      return {
        outcome: "duplicate_noop",
        reason: "Expired event must not overwrite confirmed order"
      };
    }
    return { outcome: "process", reason: "Cancel pending order and release reservations" };
  }

  // charge.refunded
  if (input.refundAlreadyRecorded) {
    return {
      outcome: "duplicate_noop",
      reason: "Refund business dedupe by (provider, providerRefundId)"
    };
  }
  if (mismatch) {
    return {
      outcome: "reconciliation",
      mismatchType: mismatch,
      reason: "Refund mismatch or exceeds paid amount"
    };
  }
  if (orderStatus !== "paid" && orderStatus !== "shipped" && orderStatus !== "refunded") {
    return {
      outcome: "reconciliation",
      mismatchType: "unmatched",
      reason: "Refund for non-paid order"
    };
  }
  return { outcome: "process", reason: "Append refund ledger entry and cumulative USD total" };
}
