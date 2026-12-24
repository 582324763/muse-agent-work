import { z } from "zod";
import { AmountMinorSchema, IsoUtcSchema, MoneySchema, OpaqueIdSchema } from "./common.js";
import { ErrorCodeSchema } from "./errors.js";

/**
 * Payment, Webhook, Refund and Reconciliation contracts (ADR §2.4, §5.2, §5.6.4).
 * Core DTOs are provider-agnostic; Stripe raw payload parsing belongs to W3 packages/integrations.
 */

export const PaymentProviderSchema = z.enum(["stripe", "paypal"]);
export type PaymentProvider = z.infer<typeof PaymentProviderSchema>;

export const PaymentStatusSchema = z.enum([
  "pending",
  "paid",
  "failed",
  "partially_refunded",
  "refunded"
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const PaymentSchema = z
  .object({
    id: OpaqueIdSchema,
    orderId: OpaqueIdSchema,
    provider: PaymentProviderSchema,
    /** Cross-event stable fact key: Stripe PaymentIntent id. (provider, providerPaymentId) unique. */
    providerPaymentId: OpaqueIdSchema,
    providerCheckoutSessionId: OpaqueIdSchema.optional(),
    providerChargeId: OpaqueIdSchema.optional(),
    amount: MoneySchema,
    status: PaymentStatusSchema,
    refundedAmountMinor: AmountMinorSchema,
    failureReasonSafeSummary: z.string().max(300).optional(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict()
  .refine((p) => p.refundedAmountMinor <= p.amount.amountMinor, {
    message: "refundedAmountMinor must not exceed paid amount"
  });
export type Payment = z.infer<typeof PaymentSchema>;

export const PaymentAttemptSchema = z
  .object({
    id: OpaqueIdSchema,
    orderId: OpaqueIdSchema,
    provider: PaymentProviderSchema,
    providerPaymentId: OpaqueIdSchema.optional(),
    status: z.enum(["pending", "succeeded", "failed"]),
    failureReasonSafeSummary: z.string().max(300).optional(),
    attemptedAt: IsoUtcSchema
  })
  .strict();
export type PaymentAttempt = z.infer<typeof PaymentAttemptSchema>;

/** Exact 4 subscribed Stripe event types (ADR §5.6.4) + compatibility type for dedupe contract tests. */
export const WEBHOOK_SUBSCRIBED_EVENTS = [
  "checkout.session.completed",
  "payment_intent.payment_failed",
  "checkout.session.expired",
  "charge.refunded"
] as const;

export const WEBHOOK_COMPATIBILITY_EVENTS = ["payment_intent.succeeded"] as const;

export const WebhookEventTypeSchema = z.enum([
  ...WEBHOOK_SUBSCRIBED_EVENTS,
  ...WEBHOOK_COMPATIBILITY_EVENTS,
  "unknown"
]);
export type WebhookEventType = z.infer<typeof WebhookEventTypeSchema>;

export const WebhookProcessingStatusSchema = z.enum([
  "received",
  "processing",
  "processed",
  "failed",
  "ignored",
  "duplicate_noop"
]);
export type WebhookProcessingStatus = z.infer<typeof WebhookProcessingStatusSchema>;

/** Event-level dedupe: (provider, eventId) composite unique. */
export const WebhookEventSchema = z
  .object({
    id: OpaqueIdSchema,
    provider: PaymentProviderSchema,
    eventId: OpaqueIdSchema,
    type: WebhookEventTypeSchema,
    receivedAt: IsoUtcSchema,
    processedAt: IsoUtcSchema.nullable(),
    processingStatus: WebhookProcessingStatusSchema,
    attemptCount: z.number().int().nonnegative(),
    payloadDigest: z.string().length(64),
    errorSafeSummary: z.string().max(300).optional()
  })
  .strict();
export type WebhookEvent = z.infer<typeof WebhookEventSchema>;

/**
 * External currency reported by a payment provider on a normalized event.
 * Must be able to express non-USD / provider-cased values so W3 can pass them into
 * `classifySnapshotMismatch` -> `PaymentReconciliationCase(currency_mismatch)`
 * instead of having zod reject the event before reconciliation (ADR §5.6.2, §5.7.4).
 * Settlement DTOs (Order/Payment/Refund/Money) remain USD literal.
 */
export const ExternalEventCurrencySchema = z.string().min(1).max(16);
export type ExternalEventCurrency = z.infer<typeof ExternalEventCurrencySchema>;

/** Normalized event DTO produced by W3 integration layer and consumed by W2 core services. */
export const NormalizedWebhookEventSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("checkout.session.completed"),
      provider: PaymentProviderSchema,
      eventId: OpaqueIdSchema,
      orderId: OpaqueIdSchema.nullable(),
      providerCheckoutSessionId: OpaqueIdSchema,
      providerPaymentId: OpaqueIdSchema,
      providerChargeId: OpaqueIdSchema.optional(),
      amountMinor: AmountMinorSchema,
      currency: ExternalEventCurrencySchema,
      receivedAt: IsoUtcSchema
    })
    .strict(),
  z
    .object({
      type: z.literal("payment_intent.payment_failed"),
      provider: PaymentProviderSchema,
      eventId: OpaqueIdSchema,
      orderId: OpaqueIdSchema.nullable(),
      providerPaymentId: OpaqueIdSchema,
      failureReasonSafeSummary: z.string().max(300).optional(),
      receivedAt: IsoUtcSchema
    })
    .strict(),
  z
    .object({
      type: z.literal("checkout.session.expired"),
      provider: PaymentProviderSchema,
      eventId: OpaqueIdSchema,
      orderId: OpaqueIdSchema.nullable(),
      providerCheckoutSessionId: OpaqueIdSchema,
      receivedAt: IsoUtcSchema
    })
    .strict(),
  z
    .object({
      type: z.literal("charge.refunded"),
      provider: PaymentProviderSchema,
      eventId: OpaqueIdSchema,
      orderId: OpaqueIdSchema.nullable(),
      providerPaymentId: OpaqueIdSchema.optional(),
      providerChargeId: OpaqueIdSchema,
      providerRefundId: OpaqueIdSchema,
      refundAmountMinor: AmountMinorSchema,
      currency: ExternalEventCurrencySchema,
      receivedAt: IsoUtcSchema
    })
    .strict(),
  /** Not subscribed in MVP; accepted only for cross-event same-payment dedupe / audit no-op. */
  z
    .object({
      type: z.literal("payment_intent.succeeded"),
      provider: PaymentProviderSchema,
      eventId: OpaqueIdSchema,
      orderId: OpaqueIdSchema.nullable(),
      providerPaymentId: OpaqueIdSchema,
      amountMinor: AmountMinorSchema,
      currency: ExternalEventCurrencySchema,
      receivedAt: IsoUtcSchema
    })
    .strict(),
  z
    .object({
      type: z.literal("unknown"),
      provider: PaymentProviderSchema,
      eventId: OpaqueIdSchema,
      rawEventName: z.string().max(200),
      receivedAt: IsoUtcSchema
    })
    .strict()
]);
export type NormalizedWebhookEvent = z.infer<typeof NormalizedWebhookEventSchema>;

export const RefundStatusSchema = z.enum(["pending", "succeeded", "failed", "canceled"]);
export type RefundStatus = z.infer<typeof RefundStatusSchema>;

/** Business dedupe by (provider, providerRefundId); never modifies frozen order snapshot. */
export const RefundSchema = z
  .object({
    id: OpaqueIdSchema,
    orderId: OpaqueIdSchema,
    paymentId: OpaqueIdSchema,
    provider: PaymentProviderSchema,
    providerRefundId: OpaqueIdSchema,
    amount: MoneySchema,
    status: RefundStatusSchema,
    reason: z.string().max(300).optional(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict();
export type Refund = z.infer<typeof RefundSchema>;

export const MismatchTypeSchema = z.enum([
  "amount_mismatch",
  "currency_mismatch",
  "order_mismatch",
  "late_payment",
  "duplicate_payment",
  "unmatched",
  "refund_exceeds_paid"
]);
export type MismatchType = z.infer<typeof MismatchTypeSchema>;

export const ReconciliationStatusSchema = z.enum(["open", "reviewing", "resolved"]);
export type ReconciliationStatus = z.infer<typeof ReconciliationStatusSchema>;

export const PaymentReconciliationCaseSchema = z
  .object({
    id: OpaqueIdSchema,
    orderId: OpaqueIdSchema.nullable(),
    provider: PaymentProviderSchema,
    providerEventId: OpaqueIdSchema,
    providerPaymentId: OpaqueIdSchema.optional(),
    providerRefundId: OpaqueIdSchema.optional(),
    mismatchType: MismatchTypeSchema,
    expectedSnapshotSummary: z.record(z.string(), z.string()),
    actualExternalFacts: z.record(z.string(), z.string()),
    status: ReconciliationStatusSchema,
    resolutionSummary: z.string().max(1000).optional(),
    createdAt: IsoUtcSchema,
    resolvedAt: IsoUtcSchema.nullable()
  })
  .strict();
export type PaymentReconciliationCase = z.infer<typeof PaymentReconciliationCaseSchema>;

/** Webhook response contract (W3 route; core error code union). */
export const WebhookResponseSchema = z
  .object({
    received: z.literal(true),
    outcome: z.enum(["processed", "duplicate_noop", "ignored"]),
    code: ErrorCodeSchema.optional()
  })
  .strict();
export type WebhookResponse = z.infer<typeof WebhookResponseSchema>;
