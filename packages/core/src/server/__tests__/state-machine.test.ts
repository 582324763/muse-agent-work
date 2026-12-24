import { describe, expect, it } from "vitest";
import {
  CouponFixture,
  EmailOutboxFixture,
  InventoryItemFixture,
  NormalizedWebhookCompletedFixture,
  NormalizedWebhookRefundFixture,
  OrderFixture,
  OrderPriceSnapshotFixture
} from "../../contracts/fixtures/index.js";
import type { OrderStatus } from "../../contracts/order.js";
import { NormalizedWebhookEventSchema } from "../../contracts/payment.js";
import type { NormalizedWebhookEvent } from "../../contracts/payment.js";
import {
  assertOrderTransition,
  classifyWebhookEventMismatch,
  decideWebhookOutcome,
  findTransition,
  nextOrderStatus
} from "../state-machine.js";
import { assertSnapshotEquality, classifySnapshotMismatch } from "../pricing-rules.js";

const baseDecision = {
  eventAlreadyRecorded: false,
  paymentAlreadyRecorded: false,
  refundAlreadyRecorded: false,
  orderStatus: "pending_payment" as OrderStatus,
  mismatch: null
};

describe("order state machine", () => {
  it("allows only legal transitions and never demotes paid", () => {
    expect(nextOrderStatus("pending_payment", "PAYMENT_SUCCEEDED")).toBe("paid");
    expect(nextOrderStatus("paid", "ADMIN_SHIP")).toBe("shipped");
    expect(nextOrderStatus("shipped", "REFUND_FULL")).toBe("refunded");
    expect(nextOrderStatus("paid", "SESSION_EXPIRED")).toBeNull();
    expect(nextOrderStatus("paid", "PAYMENT_FAILED")).toBeNull();
    expect(nextOrderStatus("paid", "EXPLICIT_CANCEL")).toBeNull();
    expect(() => assertOrderTransition("paid", "TIMEOUT")).toThrow("ORDER_STATE_CONFLICT");
  });
});

describe("webhook two-layer dedupe, equality and reconciliation", () => {
  it("processes first valid payment and returns duplicate_noop on same event.id replay", () => {
    const first = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookCompletedFixture
    });
    expect(first.outcome).toBe("process");
    const replay = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookCompletedFixture,
      eventAlreadyRecorded: true,
      paymentAlreadyRecorded: true,
      orderStatus: "paid"
    });
    expect(replay.outcome).toBe("duplicate_noop");
  });

  it("dedupes different event.id pointing at the same payment (incl. payment_intent.succeeded)", () => {
    const completed = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookCompletedFixture,
      paymentAlreadyRecorded: true,
      orderStatus: "paid"
    });
    expect(completed.outcome).toBe("duplicate_noop");

    const compatEvent: NormalizedWebhookEvent = {
      type: "payment_intent.succeeded",
      provider: "stripe",
      eventId: "evt_different_id",
      orderId: OrderFixture.id,
      providerPaymentId: "pi_example_001",
      amountMinor: 3000,
      currency: "USD",
      receivedAt: "2026-12-24T00:06:00.000Z"
    };
    expect(
      decideWebhookOutcome({ ...baseDecision, event: compatEvent, orderStatus: "paid" }).outcome
    ).toBe("duplicate_noop");
  });

  it("routes amount/currency/order mismatch to reconciliation without mutating snapshot", () => {
    const snapshot = OrderPriceSnapshotFixture;
    const mismatch = classifySnapshotMismatch(snapshot, {
      currency: "USD",
      amountMinor: 2900,
      orderId: OrderFixture.id,
      snapshotOrderId: OrderFixture.id
    });
    expect(mismatch).toBe("amount_mismatch");
    const decision = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookCompletedFixture,
      mismatch
    });
    expect(decision.outcome).toBe("reconciliation");
    expect(decision.mismatchType).toBe("amount_mismatch");
    expect(() =>
      assertSnapshotEquality(snapshot, {
        currency: "USD",
        amountMinor: 2900,
        orderId: OrderFixture.id,
        snapshotOrderId: OrderFixture.id
      })
    ).toThrow("amount_mismatch");
    expect(snapshot.total.amountMinor).toBe(3000);
  });

  it("routes cancelled order + late payment to reconciliation, never restores stock or paid", () => {
    const decision = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookCompletedFixture,
      orderStatus: "cancelled"
    });
    expect(decision.outcome).toBe("reconciliation");
    expect(decision.mismatchType).toBe("late_payment");
    expect(nextOrderStatus("cancelled", "PAYMENT_SUCCEEDED")).toBeNull();
  });

  it("parses a non-USD normalized event DTO and routes it to currency_mismatch reconciliation without side effects", () => {
    const raw = {
      ...NormalizedWebhookCompletedFixture,
      eventId: "evt_eur_mismatch",
      currency: "EUR"
    };
    const parsed = NormalizedWebhookEventSchema.parse(raw);
    if (parsed.type !== "checkout.session.completed") {
      throw new Error("expected checkout.session.completed");
    }
    expect(parsed.currency).toBe("EUR");

    // Snapshot equality classification happens BEFORE entering the state machine.
    const mismatch = classifyWebhookEventMismatch(
      OrderPriceSnapshotFixture,
      parsed,
      OrderFixture.id
    );
    expect(mismatch).toBe("currency_mismatch");
    expect(
      classifySnapshotMismatch(OrderPriceSnapshotFixture, {
        currency: parsed.currency,
        amountMinor: parsed.amountMinor,
        orderId: parsed.orderId,
        snapshotOrderId: OrderFixture.id
      })
    ).toBe("currency_mismatch");

    const decision = decideWebhookOutcome({ ...baseDecision, event: parsed, mismatch });
    expect(decision.outcome).toBe("reconciliation");
    expect(decision.mismatchType).toBe("currency_mismatch");
    expect(decision.outcome).not.toBe("process");
    expect(findTransition("pending_payment", "PAYMENT_SUCCEEDED")?.to).toBe("paid");

    // No Order / snapshot / inventory / coupon / email state is mutated on reconciliation.
    expect(OrderFixture.status).toBe("pending_payment");
    expect(OrderPriceSnapshotFixture.total.amountMinor).toBe(3000);
    expect(OrderPriceSnapshotFixture.currency).toBe("USD");
    expect(InventoryItemFixture.reserved).toBe(0);
    expect(CouponFixture.usedCount).toBe(0);
    expect(CouponFixture.reservedCount).toBe(0);
    expect(EmailOutboxFixture.status).toBe("pending");
  });

  it("ignores late failures/expired events after paid", () => {
    const failed: NormalizedWebhookEvent = {
      type: "payment_intent.payment_failed",
      provider: "stripe",
      eventId: "evt_fail_late",
      orderId: OrderFixture.id,
      providerPaymentId: "pi_example_001",
      receivedAt: "2026-12-24T00:07:00.000Z"
    };
    const expired: NormalizedWebhookEvent = {
      type: "checkout.session.expired",
      provider: "stripe",
      eventId: "evt_expire_late",
      orderId: OrderFixture.id,
      providerCheckoutSessionId: "cs_example_001",
      receivedAt: "2026-12-24T00:08:00.000Z"
    };
    expect(
      decideWebhookOutcome({ ...baseDecision, event: failed, orderStatus: "paid" }).outcome
    ).toBe("duplicate_noop");
    expect(
      decideWebhookOutcome({ ...baseDecision, event: expired, orderStatus: "paid" }).outcome
    ).toBe("duplicate_noop");
  });

  it("dedupes refunds by providerRefundId and reconciles over-refund", () => {
    const first = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookRefundFixture,
      orderStatus: "paid"
    });
    expect(first.outcome).toBe("process");
    const duplicate = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookRefundFixture,
      refundAlreadyRecorded: true,
      orderStatus: "refunded"
    });
    expect(duplicate.outcome).toBe("duplicate_noop");
    const overRefund = decideWebhookOutcome({
      ...baseDecision,
      event: NormalizedWebhookRefundFixture,
      orderStatus: "paid",
      mismatch: "refund_exceeds_paid"
    });
    expect(overRefund.outcome).toBe("reconciliation");
  });

  it("safely ignores unknown events after signature verification", () => {
    const unknown: NormalizedWebhookEvent = {
      type: "unknown",
      provider: "stripe",
      eventId: "evt_unknown",
      rawEventName: "customer.created",
      receivedAt: "2026-12-24T00:09:00.000Z"
    };
    expect(decideWebhookOutcome({ ...baseDecision, event: unknown }).outcome).toBe("ignore");
  });
});
