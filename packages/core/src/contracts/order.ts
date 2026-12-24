import { z } from "zod";
import {
  AmountMinorSchema,
  IsoUtcSchema,
  MoneySchema,
  OpaqueIdSchema,
  PositiveQuantitySchema,
  SettlementCurrencySchema,
  USStateCodeSchema
} from "./common.js";
import {
  ContractVersionV1Schema,
  ContractVersionV2Schema,
  DiscountAllocationRuleV2Schema,
  PricingConfigVersionSchema,
  TaxModeSchema
} from "./pricing.js";

/**
 * Order contracts (ADR §5.2, §5.3, §5.6.1).
 * OrderPriceSnapshot + OrderItem amounts are frozen before Checkout Session creation
 * and are immutable thereafter (Webhook, retry, admin and config changes never update them).
 */

export const OrderStatusSchema = z.enum([
  "pending_payment",
  "paid",
  "shipped",
  "cancelled",
  "refunded"
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const OrderAddressSchema = z
  .object({
    firstName: z.string().trim().min(1).max(50),
    lastName: z.string().trim().min(1).max(50),
    address1: z.string().trim().min(1).max(100),
    address2: z.string().trim().max(100).optional(),
    city: z.string().trim().min(1).max(80),
    state: USStateCodeSchema,
    postalCode: z.string().regex(/^\d{5}(?:-\d{4})?$/),
    country: z.literal("US"),
    phone: z
      .string()
      .regex(/^\+?[1-9]\d{7,14}$/)
      .optional()
  })
  .strict();
export type OrderAddress = z.infer<typeof OrderAddressSchema>;

export const ContactEmailSchema = z.string().trim().toLowerCase().email().max(254);

export const OrderItemSchema = z
  .object({
    contractVersion: ContractVersionV1Schema,
    variantId: OpaqueIdSchema,
    productId: OpaqueIdSchema,
    sku: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    options: z.record(z.string(), z.string()),
    unitPrice: MoneySchema,
    quantity: PositiveQuantitySchema,
    lineSubtotal: MoneySchema,
    discountAllocatedMinor: AmountMinorSchema
  })
  .strict();
export type OrderItem = z.infer<typeof OrderItemSchema>;

/**
 * Contract v2 OrderItem allocation fields, generated once by core's discount allocation builder
 * (server/discount-allocation.ts) and shared with the v2 tax request / Checkout line items.
 */
export const OrderItemDiscountAllocationV2Schema = z
  .object({
    contractVersion: ContractVersionV2Schema,
    allocationRuleVersion: DiscountAllocationRuleV2Schema,
    variantId: OpaqueIdSchema,
    lineSubtotal: MoneySchema,
    discountAllocatedMinor: AmountMinorSchema,
    netLineSubtotal: AmountMinorSchema
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.discountAllocatedMinor > item.lineSubtotal.amountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountAllocatedMinor"],
        message: "discountAllocatedMinor must not exceed lineSubtotal.amountMinor"
      });
    }
    if (item.netLineSubtotal !== item.lineSubtotal.amountMinor - item.discountAllocatedMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netLineSubtotal"],
        message: "netLineSubtotal must equal lineSubtotal.amountMinor - discountAllocatedMinor"
      });
    }
  });
export type OrderItemDiscountAllocationV2 = z.infer<typeof OrderItemDiscountAllocationV2Schema>;

/** Full contract v2 OrderItem; mutually exclusive with frozen v1 OrderItem. */
export const OrderItemV2Schema = OrderItemSchema.omit({ contractVersion: true })
  .extend({
    contractVersion: ContractVersionV2Schema,
    allocationRuleVersion: DiscountAllocationRuleV2Schema,
    netLineSubtotal: AmountMinorSchema
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.discountAllocatedMinor > item.lineSubtotal.amountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountAllocatedMinor"],
        message: "discountAllocatedMinor must not exceed lineSubtotal.amountMinor"
      });
    }
    if (item.netLineSubtotal !== item.lineSubtotal.amountMinor - item.discountAllocatedMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netLineSubtotal"],
        message: "netLineSubtotal must equal lineSubtotal.amountMinor - discountAllocatedMinor"
      });
    }
  });
export type OrderItemV2 = z.infer<typeof OrderItemV2Schema>;

/** Immutable monetary snapshot: single authoritative source for Webhook equality checks. */
export const OrderPriceSnapshotSchema = z
  .object({
    contractVersion: ContractVersionV1Schema,
    snapshotVersion: z.literal(1),
    currency: SettlementCurrencySchema,
    subtotal: MoneySchema,
    discountTotal: MoneySchema,
    shippingTotal: MoneySchema,
    taxTotal: MoneySchema,
    total: MoneySchema,
    taxMode: TaxModeSchema,
    pricingConfigVersion: PricingConfigVersionSchema,
    shippingZoneId: OpaqueIdSchema,
    shippingRuleId: OpaqueIdSchema,
    taxRuleId: OpaqueIdSchema.nullable(),
    taxCalculationRef: z.string().min(1).max(200).nullable(),
    frozenAt: IsoUtcSchema
  })
  .strict()
  .refine(
    (s) =>
      s.subtotal.amountMinor +
        s.shippingTotal.amountMinor +
        s.taxTotal.amountMinor -
        s.discountTotal.amountMinor ===
        s.total.amountMinor && s.total.amountMinor >= 0,
    { message: "frozen snapshot must satisfy subtotal + shipping + tax - discount = total" }
  )
  .superRefine((s, ctx) => {
    if (s.taxMode !== s.pricingConfigVersion.taxMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["taxMode"],
        message: "taxMode must match pricingConfigVersion.taxMode"
      });
    }
    if (s.taxMode === "stripe_tax" && s.taxCalculationRef === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["taxCalculationRef"],
        message: "stripe_tax snapshot requires a non-null taxCalculationRef"
      });
    }
    if (s.taxMode === "manual" && s.taxCalculationRef !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["taxCalculationRef"],
        message: "manual snapshot forbids taxCalculationRef"
      });
    }
  });
export type OrderPriceSnapshot = z.infer<typeof OrderPriceSnapshotSchema>;

export const PaymentSummarySchema = z
  .object({
    providerPaymentId: OpaqueIdSchema.optional(),
    paidAmountMinor: AmountMinorSchema,
    refundedAmountMinor: AmountMinorSchema,
    currency: SettlementCurrencySchema
  })
  .strict();
export type PaymentSummary = z.infer<typeof PaymentSummarySchema>;

export const ShipmentSummarySchema = z
  .object({
    carrier: z.string().min(1).max(100),
    trackingNumber: z.string().min(1).max(100),
    shippedAt: IsoUtcSchema,
    operatorId: OpaqueIdSchema
  })
  .strict();
export type ShipmentSummary = z.infer<typeof ShipmentSummarySchema>;

export const OrderEventTypeSchema = z.enum([
  "created",
  "paid",
  "payment_failed",
  "cancelled",
  "shipped",
  "refund_partial",
  "refunded",
  "reconciliation_opened"
]);
export type OrderEventType = z.infer<typeof OrderEventTypeSchema>;

export const OrderEventSchema = z
  .object({
    id: OpaqueIdSchema,
    orderId: OpaqueIdSchema,
    type: OrderEventTypeSchema,
    fromStatus: OrderStatusSchema.nullable(),
    toStatus: OrderStatusSchema.nullable(),
    actor: z.string().min(1).max(100),
    requestId: z.string().min(1).max(128).optional(),
    createdAt: IsoUtcSchema
  })
  .strict();
export type OrderEvent = z.infer<typeof OrderEventSchema>;

/** Server-side full order aggregate (PII included; only for authorized admin/server use). */
export const OrderSchema = z
  .object({
    contractVersion: ContractVersionV1Schema,
    id: OpaqueIdSchema,
    orderNumber: z.string().min(1).max(40),
    status: OrderStatusSchema,
    email: ContactEmailSchema,
    address: OrderAddressSchema,
    currency: SettlementCurrencySchema,
    items: z.array(OrderItemSchema).min(1),
    priceSnapshot: OrderPriceSnapshotSchema,
    paymentSummary: PaymentSummarySchema,
    shipment: ShipmentSummarySchema.optional(),
    guestTokenHash: z.string().min(1).max(128).optional(),
    createdAt: IsoUtcSchema,
    expiresAt: IsoUtcSchema,
    paidAt: IsoUtcSchema.nullable(),
    shippedAt: IsoUtcSchema.nullable(),
    updatedAt: IsoUtcSchema
  })
  .strict();
export type Order = z.infer<typeof OrderSchema>;

/** Contract v2 order aggregate: v2 line allocations must reconcile with the frozen snapshot. */
export const OrderV2Schema = OrderSchema.omit({ contractVersion: true, items: true })
  .extend({
    contractVersion: ContractVersionV2Schema,
    allocationRuleVersion: DiscountAllocationRuleV2Schema,
    items: z.array(OrderItemV2Schema).min(1)
  })
  .strict()
  .superRefine((order, ctx) => {
    const subtotal = order.items.reduce((sum, item) => sum + item.lineSubtotal.amountMinor, 0);
    const allocated = order.items.reduce((sum, item) => sum + item.discountAllocatedMinor, 0);
    const net = order.items.reduce((sum, item) => sum + item.netLineSubtotal, 0);
    if (subtotal !== order.priceSnapshot.subtotal.amountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "sum(item.lineSubtotal) must equal priceSnapshot.subtotal"
      });
    }
    if (allocated !== order.priceSnapshot.discountTotal.amountMinor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "sum(item.discountAllocatedMinor) must equal priceSnapshot.discountTotal"
      });
    }
    if (net !== subtotal - allocated) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "sum(item.netLineSubtotal) must equal subtotal - discountTotal"
      });
    }
  });
export type OrderV2 = z.infer<typeof OrderV2Schema>;

/** Minimal checkout result DTO (C-09: guest token authorization, no address PII echo). */
export const CheckoutResultOrderSchema = z
  .object({
    orderId: OpaqueIdSchema,
    orderNumber: z.string().min(1).max(40),
    status: OrderStatusSchema,
    currency: SettlementCurrencySchema,
    total: MoneySchema,
    emailLocalPartMasked: z.string().min(1).max(100),
    paidAt: IsoUtcSchema.nullable()
  })
  .strict();
export type CheckoutResultOrder = z.infer<typeof CheckoutResultOrderSchema>;

/** Admin shipment registration (W4 route, W2 service, W3/W2 outbox). */
export const ShipOrderInputSchema = z
  .object({
    carrier: z.string().trim().min(1).max(100),
    trackingNumber: z.string().trim().min(1).max(100),
    notifyCustomer: z.boolean().default(true)
  })
  .strict();
export type ShipOrderInput = z.infer<typeof ShipOrderInputSchema>;

export const AddOrderNoteInputSchema = z
  .object({
    note: z.string().trim().min(1).max(1000)
  })
  .strict();
export type AddOrderNoteInput = z.infer<typeof AddOrderNoteInputSchema>;

export const AdminOrderListQuerySchema = z
  .object({
    status: OrderStatusSchema.optional(),
    q: z.string().trim().max(120).optional(),
    from: IsoUtcSchema.optional(),
    to: IsoUtcSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20)
  })
  .strict();
export type AdminOrderListQuery = z.infer<typeof AdminOrderListQuerySchema>;
