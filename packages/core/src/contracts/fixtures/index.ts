import { z } from "zod";
import { DisplayMoneySchema, type DisplayMoney } from "../common.js";
import { ApiErrorSchema, type ApiError } from "../errors.js";
import {
  CategorySchema,
  ProductDetailSchema,
  ProductListItemSchema,
  ProductVariantSchema,
  type Category,
  type ProductDetail,
  type ProductListItem,
  type ProductVariant
} from "../catalog.js";
import {
  AddCartItemInputSchema,
  CartQuoteSchema,
  CartSchema,
  type AddCartItemInput,
  type Cart,
  type CartQuote
} from "../cart.js";
import {
  ApplyCouponInputSchema,
  CouponSchema,
  type ApplyCouponInput,
  type Coupon
} from "../coupon.js";
import { ExchangeRateSchema, type ExchangeRate } from "../exchange-rate.js";
import { InventoryItemSchema, type InventoryItem } from "../inventory.js";
import {
  CheckoutResultOrderSchema,
  OrderItemDiscountAllocationV2Schema,
  OrderItemV2Schema,
  OrderPriceSnapshotSchema,
  OrderSchema,
  type CheckoutResultOrder,
  type Order,
  type OrderAddress,
  type OrderItemDiscountAllocationV2,
  type OrderItemV2,
  type OrderPriceSnapshot
} from "../order.js";
import {
  NormalizedWebhookEventSchema,
  PaymentReconciliationCaseSchema,
  PaymentSchema,
  RefundSchema,
  WebhookEventSchema,
  WebhookResponseSchema,
  type NormalizedWebhookEvent,
  type Payment,
  type PaymentReconciliationCase,
  type Refund,
  type WebhookEvent,
  type WebhookResponse
} from "../payment.js";
import {
  AuditLogSchema,
  DashboardSummarySchema,
  EmailOutboxSchema,
  AdminMeResponseSchema,
  IdempotencyRecordSchema,
  type AdminMeResponse,
  type AuditLog,
  type DashboardSummary,
  type EmailOutbox,
  type IdempotencyRecord
} from "../identity.js";
import {
  CheckoutLineItemV2Schema,
  CONTRACT_VERSION_V2,
  DISCOUNT_ALLOCATION_RULE_V2,
  PriceQuoteSchema,
  PricingConfigVersionSchema,
  ShippingOptionSchema,
  ShippingRuleSchema,
  ShippingZoneSchema,
  TaxEstimateRequestV2Schema,
  TaxQuoteSchema,
  TaxRateRuleSchema,
  TaxSettingsSchema,
  type CheckoutLineItemV2,
  type PriceQuote,
  type PricingConfigVersion,
  type ShippingOption,
  type ShippingRule,
  type ShippingZone,
  type TaxEstimateRequestV2,
  type TaxQuote,
  type TaxRateRule,
  type TaxSettings
} from "../pricing.js";
import {
  CheckoutSessionRequestSchema,
  CheckoutSessionResponseSchema,
  QuoteCartRequestSchema,
  type CheckoutSessionRequest,
  type CheckoutSessionResponse,
  type QuoteCartRequest
} from "../endpoints.js";

/**
 * Co-located contract fixtures (ADR §5.7.3).
 * Synthetic values only: no real secrets, tokens, card data or customer PII.
 * All fixtures are validated against their zod schemas by validateAllFixtures().
 */

const T0 = "2026-12-24T00:00:00.000Z";
const T1 = "2026-12-24T00:05:00.000Z";
const T2 = "2026-12-24T00:30:00.000Z";
const T3 = "2026-12-24T01:00:00.000Z";
const T24H = "2026-12-25T00:00:00.000Z";

const CATEGORY_ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";
const VARIANT_ID = "33333333-3333-4333-8333-333333333333";
const ORDER_ID = "44444444-4444-4444-8444-444444444444";
const PAYMENT_ID = "55555555-5555-4555-8555-555555555555";
const ZONE_ID = "66666666-6666-4666-8666-666666666666";
const RULE_ID = "77777777-7777-4777-8777-777777777777";
const TAX_SETTINGS_ID = "88888888-8888-4888-8888-888888888888";
const TAX_RULE_ID = "99999999-9999-4999-8999-999999999999";
const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USD_24 = { amountMinor: 2400, currency: "USD" } as const;
const USD_6 = { amountMinor: 600, currency: "USD" } as const;
const USD_30 = { amountMinor: 3000, currency: "USD" } as const;

export const CategoryFixture: Category = {
  id: CATEGORY_ID,
  slug: "scents",
  name: "Home Scents",
  description: "Candles and diffusers",
  sortOrder: 1,
  createdAt: T0,
  updatedAt: T0
};

export const ProductVariantFixture: ProductVariant = {
  id: VARIANT_ID,
  productId: PRODUCT_ID,
  sku: "LUM-CANDLE-LAV-200",
  title: "Lavender Candle 200g",
  options: { scent: "lavender", size: "200g" },
  price: USD_24,
  stockAvailable: 50,
  active: true,
  createdAt: T0,
  updatedAt: T0
};

export const ProductListItemFixture: ProductListItem = {
  id: PRODUCT_ID,
  slug: "lavender-soy-candle",
  title: "Lavender Soy Candle",
  description: "Hand-poured soy candle for home living.",
  categoryId: CATEGORY_ID,
  seoTitle: "Lavender Soy Candle | Lumora",
  seoDescription: "A calm, clean-burning soy candle.",
  images: [
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      productId: PRODUCT_ID,
      r2Key: "products/lavender-soy-candle/main.webp",
      url: "https://cdn.lumora.shop/products/lavender-soy-candle/main.webp",
      alt: "Lavender soy candle",
      sortOrder: 0
    }
  ],
  variants: [ProductVariantFixture],
  createdAt: T0,
  updatedAt: T0
};

export const ProductDetailFixture: ProductDetail = {
  ...ProductListItemFixture,
  status: "active",
  variants: [ProductVariantFixture]
};

export const ShippingZoneFixture: ShippingZone = {
  id: ZONE_ID,
  name: "US Standard",
  countries: ["US"],
  priority: 10,
  enabled: true,
  version: "v1",
  effectiveFrom: T0,
  effectiveTo: null,
  updatedAt: T0
};

export const ShippingRuleFixture: ShippingRule = {
  id: RULE_ID,
  zoneId: ZONE_ID,
  code: "standard_us",
  name: "Standard US Shipping",
  fixedRateMinor: 600,
  freeShippingThresholdMinor: 5000,
  enabled: true,
  version: "v1",
  effectiveFrom: T0,
  effectiveTo: null,
  updatedAt: T0
};

export const TaxSettingsFixture: TaxSettings = {
  id: TAX_SETTINGS_ID,
  mode: "manual",
  enabled: true,
  version: "v1",
  effectiveFrom: T0,
  updatedAt: T0
};

export const TaxRateRuleFixture: TaxRateRule = {
  id: TAX_RULE_ID,
  country: "US",
  state: "CA",
  rateBp: 0,
  appliesToGoods: true,
  appliesToShipping: false,
  enabled: true,
  version: "v1",
  effectiveFrom: T0,
  effectiveTo: null,
  updatedAt: T0
};

export const PricingConfigVersionFixture: PricingConfigVersion = {
  version: "pcv-1",
  shippingZoneId: ZONE_ID,
  shippingZoneVersion: "v1",
  shippingRuleId: RULE_ID,
  shippingRuleVersion: "v1",
  taxSettingsId: TAX_SETTINGS_ID,
  taxSettingsVersion: "v1",
  taxMode: "manual",
  taxRuleId: TAX_RULE_ID,
  taxRuleVersion: "v1",
  createdAt: T0
};

export const ShippingOptionFixture: ShippingOption = {
  code: "standard_us",
  label: "Standard US Shipping",
  price: USD_6,
  zoneId: ZONE_ID,
  ruleId: RULE_ID,
  ruleVersion: "v1",
  freeShippingThresholdMinor: 5000,
  configVersion: "pcv-1"
};

export const TaxQuoteFixture: TaxQuote = {
  currency: "USD",
  taxMode: "manual",
  taxBaseMinor: 2400,
  taxAmountMinor: 0,
  taxRuleId: TAX_RULE_ID,
  taxRateBp: 0,
  taxCalculationRef: null,
  configVersion: "pcv-1"
};

export const PriceQuoteFixture: PriceQuote = {
  quoteId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  currency: "USD",
  lines: [{ variantId: VARIANT_ID, quantity: 1, unitPrice: USD_24, lineSubtotal: USD_24 }],
  subtotal: USD_24,
  discountTotal: { amountMinor: 0, currency: "USD" },
  shippingTotal: USD_6,
  taxTotal: { amountMinor: 0, currency: "USD" },
  total: USD_30,
  shippingOption: ShippingOptionFixture,
  taxQuote: TaxQuoteFixture,
  pricingConfigVersion: PricingConfigVersionFixture,
  createdAt: T0,
  expiresAt: T2
};

export const CartQuoteFixture: CartQuote = {
  currency: "USD",
  lines: [
    {
      variantId: VARIANT_ID,
      productId: PRODUCT_ID,
      sku: "LUM-CANDLE-LAV-200",
      title: "Lavender Candle 200g",
      unitPrice: USD_24,
      quantity: 1,
      lineSubtotal: USD_24
    }
  ],
  subtotal: USD_24,
  discountTotal: { amountMinor: 0, currency: "USD" },
  shippingTotal: USD_6,
  taxTotal: { amountMinor: 0, currency: "USD" },
  grandTotal: USD_30,
  freeShippingProgress: { thresholdMinor: 5000, remainingMinor: 2600, qualified: false },
  taxMode: "manual",
  pricingConfigVersion: "pcv-1",
  expiresAt: T2
};

export const CartFixture: Cart = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  items: CartQuoteFixture.lines,
  quote: CartQuoteFixture,
  expiresAt: T2,
  updatedAt: T0
};

export const CouponFixture: Coupon = {
  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  code: "WELCOME10",
  rule: { type: "percentage", discountBp: 1000, minSubtotalMinor: 0, maxDiscountMinor: 1000 },
  startsAt: T0,
  endsAt: T3,
  usageLimit: 100,
  usedCount: 0,
  reservedCount: 0,
  active: true,
  createdAt: T0,
  updatedAt: T0
};

export const ExchangeRateFixture: ExchangeRate = {
  id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  baseCurrency: "USD",
  quoteCurrency: "EUR",
  rate: "0.92000000",
  source: "admin_manual_seed",
  effectiveFrom: T0,
  effectiveTo: null,
  version: "er-eur-v1",
  enabled: true,
  updatedAt: T0
};

export const DisplayMoneyFixture: DisplayMoney = {
  amountMinor: 2208,
  currency: "EUR",
  displayOnly: true,
  sourceAmountMinor: 2400,
  sourceCurrency: "USD",
  rateVersion: "er-eur-v1"
};

export const InventoryItemFixture: InventoryItem = {
  variantId: VARIANT_ID,
  sku: "LUM-CANDLE-LAV-200",
  onHand: 50,
  reserved: 0,
  available: 50,
  lowStockThreshold: 5,
  updatedAt: T0
};

export const OrderAddressFixture: OrderAddress = {
  firstName: "Alex",
  lastName: "Tester",
  address1: "123 Example St",
  city: "San Francisco",
  state: "CA",
  postalCode: "94105",
  country: "US",
  phone: "+14155550123"
};

export const OrderPriceSnapshotFixture: OrderPriceSnapshot = {
  snapshotVersion: 1,
  currency: "USD",
  subtotal: USD_24,
  discountTotal: { amountMinor: 0, currency: "USD" },
  shippingTotal: USD_6,
  taxTotal: { amountMinor: 0, currency: "USD" },
  total: USD_30,
  taxMode: "manual",
  pricingConfigVersion: PricingConfigVersionFixture,
  shippingZoneId: ZONE_ID,
  shippingRuleId: RULE_ID,
  taxRuleId: TAX_RULE_ID,
  taxCalculationRef: null,
  frozenAt: T0
};

export const OrderFixture: Order = {
  id: ORDER_ID,
  orderNumber: "LM-20261224-0001",
  status: "pending_payment",
  email: "buyer@example.com",
  address: OrderAddressFixture,
  currency: "USD",
  items: [
    {
      variantId: VARIANT_ID,
      productId: PRODUCT_ID,
      sku: "LUM-CANDLE-LAV-200",
      title: "Lavender Candle 200g",
      options: { scent: "lavender", size: "200g" },
      unitPrice: USD_24,
      quantity: 1,
      lineSubtotal: USD_24,
      discountAllocatedMinor: 0
    }
  ],
  priceSnapshot: OrderPriceSnapshotFixture,
  paymentSummary: {
    paidAmountMinor: 0,
    refundedAmountMinor: 0,
    currency: "USD"
  },
  guestTokenHash: "synthetic-guest-token-hash-8f3c2a19",
  createdAt: T0,
  expiresAt: T2,
  paidAt: null,
  shippedAt: null,
  updatedAt: T0
};

/**
 * Contract v2 fixtures (Codex e090345b): one line L=2400, D=400, A=400, N=2000.
 * A single frozen allocation feeds OrderItem v2, v2 tax request and Checkout line items.
 */
export const OrderItemDiscountAllocationV2Fixture: OrderItemDiscountAllocationV2 = {
  contractVersion: CONTRACT_VERSION_V2,
  allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
  variantId: VARIANT_ID,
  lineSubtotal: USD_24,
  discountAllocatedMinor: 400,
  netLineSubtotal: 2000
};
export const OrderItemV2Fixture: OrderItemV2 = {
  ...OrderFixture.items[0]!,
  contractVersion: CONTRACT_VERSION_V2,
  allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
  discountAllocatedMinor: 400,
  netLineSubtotal: 2000
};
export const TaxEstimateRequestV2Fixture: TaxEstimateRequestV2 = {
  contractVersion: CONTRACT_VERSION_V2,
  allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
  currency: "USD",
  destination: { country: "US", state: "CA", postalCode: "94105" },
  lines: [
    {
      lineIndex: 0,
      variantId: VARIANT_ID,
      lineSubtotalMinor: 2400,
      discountAllocatedMinor: 400,
      netLineSubtotal: 2000,
      participating: true,
      allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2
    }
  ],
  subtotalMinor: 2400,
  discountMinor: 400,
  shippingMinor: 600,
  pricingConfigVersion: "pcv-1"
};
export const CheckoutLineItemV2Fixture: CheckoutLineItemV2 = {
  contractVersion: CONTRACT_VERSION_V2,
  allocationRuleVersion: DISCOUNT_ALLOCATION_RULE_V2,
  lineIndex: 0,
  variantId: VARIANT_ID,
  lineSubtotal: USD_24,
  discountAllocatedMinor: 400,
  netLineSubtotal: 2000
};

export const PaymentFixture: Payment = {
  id: PAYMENT_ID,
  orderId: ORDER_ID,
  provider: "stripe",
  providerPaymentId: "pi_example_001",
  providerCheckoutSessionId: "cs_example_001",
  amount: USD_30,
  status: "paid",
  refundedAmountMinor: 0,
  createdAt: T1,
  updatedAt: T1
};

export const RefundFixture: Refund = {
  id: "10101010-1010-4010-8010-101010101010",
  orderId: ORDER_ID,
  paymentId: PAYMENT_ID,
  provider: "stripe",
  providerRefundId: "re_example_001",
  amount: USD_30,
  status: "succeeded",
  createdAt: T2,
  updatedAt: T2
};

export const WebhookEventFixture: WebhookEvent = {
  id: "12121212-1212-4212-8212-121212121212",
  provider: "stripe",
  eventId: "evt_example_001",
  type: "checkout.session.completed",
  receivedAt: T1,
  processedAt: T1,
  processingStatus: "processed",
  attemptCount: 1,
  payloadDigest: "a".repeat(64)
};

export const NormalizedWebhookCompletedFixture: NormalizedWebhookEvent = {
  type: "checkout.session.completed",
  provider: "stripe",
  eventId: "evt_example_001",
  orderId: ORDER_ID,
  providerCheckoutSessionId: "cs_example_001",
  providerPaymentId: "pi_example_001",
  amountMinor: 3000,
  currency: "USD",
  receivedAt: T1
};

export const NormalizedWebhookRefundFixture: NormalizedWebhookEvent = {
  type: "charge.refunded",
  provider: "stripe",
  eventId: "evt_example_002",
  orderId: ORDER_ID,
  providerChargeId: "ch_example_001",
  providerRefundId: "re_example_001",
  refundAmountMinor: 3000,
  currency: "USD",
  receivedAt: T2
};

export const ReconciliationCaseFixture: PaymentReconciliationCase = {
  id: "13131313-1313-4313-8313-131313131313",
  orderId: ORDER_ID,
  provider: "stripe",
  providerEventId: "evt_example_bad",
  providerPaymentId: "pi_example_bad",
  mismatchType: "amount_mismatch",
  expectedSnapshotSummary: { totalMinor: "3000", currency: "USD" },
  actualExternalFacts: { amountMinor: "2900", currency: "USD" },
  status: "open",
  createdAt: T1,
  resolvedAt: null
};

export const IdempotencyRecordFixture: IdempotencyRecord = {
  id: "14141414-1414-4414-8414-141414141414",
  scopeType: "checkout",
  scopeId: "synthetic-hash-of-cart-token",
  method: "POST",
  normalizedRoute: "/api/checkout/session",
  key: "idem_example_key_0001",
  requestHash: "b".repeat(64),
  status: "succeeded",
  responseStatus: 200,
  responseBodySafeSnapshot: JSON.stringify({
    data: {
      orderId: ORDER_ID,
      checkoutUrl: "https://checkout.stripe.com/c/pay/cs_example_001",
      expiresAt: T2
    }
  }),
  resourceId: ORDER_ID,
  lockedAt: T0,
  expiresAt: T24H,
  createdAt: T0,
  updatedAt: T0
};

export const AdminMeFixture: AdminMeResponse = {
  id: ADMIN_ID,
  login: "ops@example.com",
  role: "operator"
};

export const EmailOutboxFixture: EmailOutbox = {
  id: "15151515-1515-4515-8515-151515151515",
  template: "order_confirmation",
  orderId: ORDER_ID,
  recipient: "buyer@example.com",
  dedupeKey: "order_confirmation:order:paid:evt_example_001",
  status: "pending",
  attempts: 0,
  createdAt: T1,
  sentAt: null
};

export const AuditLogFixture: AuditLog = {
  id: "16161616-1616-4616-8616-161616161616",
  actorId: ADMIN_ID,
  action: "order.ship",
  entityType: "order",
  entityId: ORDER_ID,
  beforeSafeSummary: { status: "paid" },
  afterSafeSummary: { status: "shipped" },
  requestId: "req_example_001",
  createdAt: T2
};

export const DashboardSummaryFixture: DashboardSummary = {
  timezone: "UTC",
  date: "2026-12-24",
  todayOrderCount: 1,
  todayGrossSales: USD_30,
  paidOrderBasis: "paid_and_later_excluding_cancelled",
  lowStockItems: []
};

export const AddCartItemInputFixture: AddCartItemInput = { variantId: VARIANT_ID, quantity: 1 };
export const ApplyCouponInputFixture: ApplyCouponInput = { code: "WELCOME10" };
export const QuoteCartRequestFixture: QuoteCartRequest = {
  destination: { country: "US", state: "CA", postalCode: "94105" },
  shippingMethodCode: "standard_us",
  displayCurrency: "EUR"
};
export const CheckoutSessionRequestFixture: CheckoutSessionRequest = {
  email: "buyer@example.com",
  address: OrderAddressFixture,
  shippingMethodCode: "standard_us"
};
export const CheckoutSessionResponseFixture: CheckoutSessionResponse = {
  orderId: ORDER_ID,
  checkoutUrl: "https://checkout.stripe.com/c/pay/cs_example_001",
  expiresAt: T2
};
export const CheckoutResultOrderFixture: CheckoutResultOrder = {
  orderId: ORDER_ID,
  orderNumber: "LM-20261224-0001",
  status: "pending_payment",
  currency: "USD",
  total: USD_30,
  emailLocalPartMasked: "b***@example.com",
  paidAt: null
};
export const WebhookResponseFixture: WebhookResponse = { received: true, outcome: "processed" };
export const ApiErrorFixture: ApiError = {
  error: {
    code: "INSUFFICIENT_STOCK",
    message: "Insufficient stock for the requested quantity.",
    requestId: "req_example_002"
  }
};

/** Parse every fixture with its schema; throws with the first failing fixture name. */
export function validateAllFixtures(): { ok: true; count: number } {
  const checks: readonly [string, z.ZodTypeAny, unknown][] = [
    ["CategoryFixture", CategorySchema, CategoryFixture],
    ["ProductVariantFixture", ProductVariantSchema, ProductVariantFixture],
    ["ProductListItemFixture", ProductListItemSchema, ProductListItemFixture],
    ["ProductDetailFixture", ProductDetailSchema, ProductDetailFixture],
    ["ShippingZoneFixture", ShippingZoneSchema, ShippingZoneFixture],
    ["ShippingRuleFixture", ShippingRuleSchema, ShippingRuleFixture],
    ["TaxSettingsFixture", TaxSettingsSchema, TaxSettingsFixture],
    ["TaxRateRuleFixture", TaxRateRuleSchema, TaxRateRuleFixture],
    ["PricingConfigVersionFixture", PricingConfigVersionSchema, PricingConfigVersionFixture],
    ["ShippingOptionFixture", ShippingOptionSchema, ShippingOptionFixture],
    ["TaxQuoteFixture", TaxQuoteSchema, TaxQuoteFixture],
    ["PriceQuoteFixture", PriceQuoteSchema, PriceQuoteFixture],
    ["CartQuoteFixture", CartQuoteSchema, CartQuoteFixture],
    ["CartFixture", CartSchema, CartFixture],
    ["CouponFixture", CouponSchema, CouponFixture],
    ["ExchangeRateFixture", ExchangeRateSchema, ExchangeRateFixture],
    ["DisplayMoneyFixture", DisplayMoneySchema, DisplayMoneyFixture],
    ["InventoryItemFixture", InventoryItemSchema, InventoryItemFixture],
    ["OrderPriceSnapshotFixture", OrderPriceSnapshotSchema, OrderPriceSnapshotFixture],
    ["OrderFixture", OrderSchema, OrderFixture],
    [
      "OrderItemDiscountAllocationV2Fixture",
      OrderItemDiscountAllocationV2Schema,
      OrderItemDiscountAllocationV2Fixture
    ],
    ["OrderItemV2Fixture", OrderItemV2Schema, OrderItemV2Fixture],
    ["TaxEstimateRequestV2Fixture", TaxEstimateRequestV2Schema, TaxEstimateRequestV2Fixture],
    ["CheckoutLineItemV2Fixture", CheckoutLineItemV2Schema, CheckoutLineItemV2Fixture],
    ["PaymentFixture", PaymentSchema, PaymentFixture],
    ["RefundFixture", RefundSchema, RefundFixture],
    ["WebhookEventFixture", WebhookEventSchema, WebhookEventFixture],
    [
      "NormalizedWebhookCompletedFixture",
      NormalizedWebhookEventSchema,
      NormalizedWebhookCompletedFixture
    ],
    [
      "NormalizedWebhookRefundFixture",
      NormalizedWebhookEventSchema,
      NormalizedWebhookRefundFixture
    ],
    ["ReconciliationCaseFixture", PaymentReconciliationCaseSchema, ReconciliationCaseFixture],
    ["IdempotencyRecordFixture", IdempotencyRecordSchema, IdempotencyRecordFixture],
    ["AdminMeFixture", AdminMeResponseSchema, AdminMeFixture],
    ["EmailOutboxFixture", EmailOutboxSchema, EmailOutboxFixture],
    ["AuditLogFixture", AuditLogSchema, AuditLogFixture],
    ["DashboardSummaryFixture", DashboardSummarySchema, DashboardSummaryFixture],
    ["AddCartItemInputFixture", AddCartItemInputSchema, AddCartItemInputFixture],
    ["ApplyCouponInputFixture", ApplyCouponInputSchema, ApplyCouponInputFixture],
    ["QuoteCartRequestFixture", QuoteCartRequestSchema, QuoteCartRequestFixture],
    ["CheckoutSessionRequestFixture", CheckoutSessionRequestSchema, CheckoutSessionRequestFixture],
    [
      "CheckoutSessionResponseFixture",
      CheckoutSessionResponseSchema,
      CheckoutSessionResponseFixture
    ],
    ["CheckoutResultOrderFixture", CheckoutResultOrderSchema, CheckoutResultOrderFixture],
    ["WebhookResponseFixture", WebhookResponseSchema, WebhookResponseFixture],
    ["ApiErrorFixture", ApiErrorSchema, ApiErrorFixture]
  ];

  for (const [name, schema, value] of checks) {
    const result = schema.safeParse(value);
    if (!result.success) {
      throw new Error(`Fixture ${name} failed: ${JSON.stringify(result.error.issues)}`);
    }
  }
  return { ok: true, count: checks.length };
}
