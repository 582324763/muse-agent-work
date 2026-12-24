import { z } from "zod";
import {
  ApiSuccessSchema,
  API_VERSION_PREFIX,
  type ApiSuccess,
  IsoUtcSchema,
  OpaqueIdSchema,
  Paginated,
  paginatedSchema,
  PaginationQuerySchema
} from "./common.js";
import { type ErrorCode } from "./errors.js";
import {
  CategorySchema,
  ProductDetailSchema,
  ProductListItemSchema,
  ProductListQuerySchema,
  ProductSchema,
  ProductStatusSchema,
  UploadPresignRequestSchema,
  UploadPresignResponseSchema
} from "./catalog.js";
import { AddCartItemInputSchema, CartSchema, UpdateCartItemInputSchema } from "./cart.js";
import {
  AdminCreateCouponInputSchema,
  AdminUpdateCouponInputSchema,
  ApplyCouponInputSchema,
  CouponSchema
} from "./coupon.js";
import {
  AdminUpsertExchangeRateInputSchema,
  AdminUpdateExchangeRateInputSchema,
  DisplayCurrencyQuerySchema,
  ExchangeRateSchema
} from "./exchange-rate.js";
import {
  AdminAdjustInventoryInputSchema,
  AdminInventoryListQuerySchema,
  InventoryItemSchema
} from "./inventory.js";
import {
  CheckoutResultOrderSchema,
  ContactEmailSchema,
  OrderAddressSchema,
  OrderSchema,
  AdminOrderListQuerySchema,
  AddOrderNoteInputSchema,
  ShipOrderInputSchema
} from "./order.js";
import {
  PaymentReconciliationCaseSchema,
  ReconciliationStatusSchema,
  WebhookResponseSchema
} from "./payment.js";
import {
  AdminMeResponseSchema,
  DashboardSummarySchema,
  type IdempotencyRequirement
} from "./identity.js";
import {
  AdminUpsertShippingZoneInputSchema,
  AdminUpsertShippingRuleInputSchema,
  AdminUpdateTaxSettingsInputSchema,
  AdminUpsertTaxRateRuleInputSchema,
  PriceQuoteSchema,
  ShippingDestinationSchema,
  ShippingRuleSchema,
  ShippingZoneSchema,
  TaxRateRuleSchema,
  TaxSettingsSchema
} from "./pricing.js";

/**
 * Full endpoint contract registry (ADR §5.4, §5.7.3).
 * T005 defines request/response schemas, auth, Idempotency-Key requirement, rate limiting
 * and error codes here in packages/core ONLY. Route implementations stay with their owners:
 * W2 (catalog/cart/quote), W3 (checkout/webhooks), W4 (admin). /health is excluded (W5+Codex, C-02).
 */

export const AuthModeSchema = z.enum(["none", "cart_token", "admin_session", "guest_token"]);
export type AuthMode = z.infer<typeof AuthModeSchema>;
/** IdempotencyRequirement is owned by identity.ts (ADR §5.6.3); not re-exported here to avoid barrel collision. */
export type EndpointOwner = "W2" | "W3" | "W4";
export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface EndpointContract<Req extends z.ZodTypeAny, Res extends z.ZodTypeAny> {
  readonly method: HttpMethod;
  /** Path relative to API_VERSION_PREFIX (frozen "" per C-09; unprefixed /api/...). */
  readonly path: string;
  readonly owner: EndpointOwner;
  readonly auth: AuthMode;
  readonly adminRoles?: readonly ("read_only" | "operator" | "admin")[];
  readonly idempotencyKey: IdempotencyRequirement;
  readonly rateLimited: boolean;
  readonly request: Req;
  readonly response: Res;
  readonly errorCodes: readonly ErrorCode[];
  readonly notes: string;
}

export function defineEndpoint<Req extends z.ZodTypeAny, Res extends z.ZodTypeAny>(
  spec: EndpointContract<Req, Res>
): EndpointContract<Req, Res> {
  return spec;
}

const COMMON_READ_ERRORS = ["BAD_REQUEST", "VALIDATION_ERROR", "INTERNAL_ERROR"] as const;
const COMMON_READ_RATE_LIMITED_ERRORS = [...COMMON_READ_ERRORS, "RATE_LIMITED"] as const;
const COMMON_WRITE_ERRORS = [
  "BAD_REQUEST",
  "VALIDATION_ERROR",
  "FORBIDDEN",
  "RATE_LIMITED",
  "INTERNAL_ERROR"
] as const;
const ADMIN_READ_ERRORS = [
  "BAD_REQUEST",
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "ACCOUNT_DISABLED",
  "RATE_LIMITED",
  "INTERNAL_ERROR"
] as const;
const ADMIN_WRITE_ERRORS = [
  "BAD_REQUEST",
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "ACCOUNT_DISABLED",
  "IDEMPOTENCY_KEY_INVALID",
  "IDEMPOTENCY_CONFLICT",
  "IDEMPOTENCY_IN_PROGRESS",
  "RATE_LIMITED",
  "INTERNAL_ERROR"
] as const;

const SlugParamSchema = z.object({ slug: z.string().min(1).max(120) }).strict();
const IdParamSchema = z.object({ id: OpaqueIdSchema }).strict();
const VariantIdParamSchema = z.object({ variantId: OpaqueIdSchema }).strict();
const EmptyQuerySchema = z.object({}).strict();
const NoBodySchema = z.object({}).strict();

/** Reusable safe response snapshot for write endpoints with no resource body. */
export const OkResponseSchema = z.object({ ok: z.literal(true) }).strict();

// ---------------------------------------------------------------------------
// Catalog (W2)
// ---------------------------------------------------------------------------

export const GET_PRODUCTS = defineEndpoint({
  method: "GET",
  path: "/api/products",
  owner: "W2",
  auth: "none",
  idempotencyKey: "forbidden",
  rateLimited: true,
  request: ProductListQuerySchema,
  response: ApiSuccessSchema(paginatedSchema(ProductListItemSchema)),
  errorCodes: COMMON_READ_RATE_LIMITED_ERRORS,
  notes: "Only active products and active variants; stable sort; USD Money + optional DisplayMoney."
});

export const GET_PRODUCT_BY_SLUG = defineEndpoint({
  method: "GET",
  path: "/api/products/[slug]",
  owner: "W2",
  auth: "none",
  idempotencyKey: "forbidden",
  rateLimited: true,
  request: z.object({ params: SlugParamSchema, query: DisplayCurrencyQuerySchema }).strict(),
  response: ApiSuccessSchema(ProductDetailSchema),
  errorCodes: [...COMMON_READ_RATE_LIMITED_ERRORS, "NOT_FOUND"] as const,
  notes: "Only active product; hides inactive variants and cost/internal fields."
});

export const GET_CATEGORIES = defineEndpoint({
  method: "GET",
  path: "/api/categories",
  owner: "W2",
  auth: "none",
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(z.array(CategorySchema)),
  errorCodes: COMMON_READ_ERRORS,
  notes: "Public category list."
});

// ---------------------------------------------------------------------------
// Cart, coupon, quote (W2)
// ---------------------------------------------------------------------------

export const GET_CART = defineEndpoint({
  method: "GET",
  path: "/api/cart",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: DisplayCurrencyQuerySchema,
  response: ApiSuccessSchema(CartSchema),
  errorCodes: [...COMMON_READ_ERRORS, "UNAUTHENTICATED"] as const,
  notes: "Cart token in HttpOnly/SameSite cookie; quote recomputed server-side."
});

export const POST_CART_ITEMS = defineEndpoint({
  method: "POST",
  path: "/api/cart/items",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "optional",
  rateLimited: true,
  request: AddCartItemInputSchema,
  response: ApiSuccessSchema(CartSchema),
  errorCodes: [
    ...COMMON_WRITE_ERRORS,
    "UNAUTHENTICATED",
    "VARIANT_NOT_FOUND",
    "PRODUCT_UNAVAILABLE",
    "INSUFFICIENT_STOCK",
    "CURRENCY_UNSUPPORTED"
  ] as const,
  notes: "Accepts only variantId + quantity; rejects any price/currency fields via .strict()."
});

export const PATCH_CART_ITEM = defineEndpoint({
  method: "PATCH",
  path: "/api/cart/items/[variantId]",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: VariantIdParamSchema, body: UpdateCartItemInputSchema }).strict(),
  response: ApiSuccessSchema(CartSchema),
  errorCodes: [
    ...COMMON_WRITE_ERRORS,
    "UNAUTHENTICATED",
    "CART_ITEM_NOT_FOUND",
    "PRODUCT_UNAVAILABLE",
    "INSUFFICIENT_STOCK"
  ] as const,
  notes: "Quantity-only mutation; full cart quote recomputed."
});

export const DELETE_CART_ITEM = defineEndpoint({
  method: "DELETE",
  path: "/api/cart/items/[variantId]",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: VariantIdParamSchema }).strict(),
  response: ApiSuccessSchema(CartSchema),
  errorCodes: [...COMMON_WRITE_ERRORS, "UNAUTHENTICATED", "CART_ITEM_NOT_FOUND"] as const,
  notes: "Removes line and recomputes quote."
});

export const POST_CART_COUPON = defineEndpoint({
  method: "POST",
  path: "/api/cart/coupon",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "optional",
  rateLimited: true,
  request: ApplyCouponInputSchema,
  response: ApiSuccessSchema(CartSchema),
  errorCodes: [
    ...COMMON_WRITE_ERRORS,
    "UNAUTHENTICATED",
    "COUPON_NOT_FOUND",
    "COUPON_INVALID",
    "COUPON_EXPIRED",
    "COUPON_MIN_SUBTOTAL_NOT_MET",
    "COUPON_NOT_APPLICABLE",
    "COUPON_USAGE_LIMIT_REACHED"
  ] as const,
  notes: "One coupon per order, no stacking (C-06 frozen rule); transactional validation."
});

export const DELETE_CART_COUPON = defineEndpoint({
  method: "DELETE",
  path: "/api/cart/coupon",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "optional",
  rateLimited: true,
  request: NoBodySchema,
  response: ApiSuccessSchema(CartSchema),
  errorCodes: [...COMMON_WRITE_ERRORS, "UNAUTHENTICATED"] as const,
  notes: "Removes coupon and releases reservation."
});

export const QuoteCartRequestSchema = z
  .object({
    destination: ShippingDestinationSchema,
    shippingMethodCode: z.string().min(1).max(64).optional(),
    couponCode: z.string().min(1).max(40).optional(),
    displayCurrency: z.enum(["USD", "EUR", "GBP"]).optional()
  })
  .strict();
export type QuoteCartRequest = z.infer<typeof QuoteCartRequestSchema>;

export const POST_CART_QUOTE = defineEndpoint({
  method: "POST",
  path: "/api/cart/quote",
  owner: "W2",
  auth: "cart_token",
  idempotencyKey: "optional",
  rateLimited: true,
  request: QuoteCartRequestSchema,
  response: ApiSuccessSchema(PriceQuoteSchema),
  errorCodes: [
    ...COMMON_WRITE_ERRORS,
    "UNAUTHENTICATED",
    "PRODUCT_UNAVAILABLE",
    "INSUFFICIENT_STOCK",
    "SHIPPING_UNAVAILABLE",
    "TAX_CONFIG_UNAVAILABLE",
    "CURRENCY_UNSUPPORTED",
    "COUPON_INVALID",
    "COUPON_EXPIRED",
    "COUPON_MIN_SUBTOTAL_NOT_MET",
    "PRICE_CHANGED"
  ] as const,
  notes:
    "Core deterministic shipping/manual tax or TaxEstimateProvider port (W3 adapter); USD authoritative."
});

// ---------------------------------------------------------------------------
// Checkout & Webhook (W3 routes; schemas owned by W2/T005)
// ---------------------------------------------------------------------------

/** Client submits contact/address/shipping choice only; no monetary, currency or guest token fields. */
export const CheckoutSessionRequestSchema = z
  .object({
    email: ContactEmailSchema,
    address: OrderAddressSchema,
    shippingMethodCode: z.string().min(1).max(64)
  })
  .strict();
export type CheckoutSessionRequest = z.infer<typeof CheckoutSessionRequestSchema>;

export const CheckoutSessionResponseSchema = z
  .object({
    orderId: OpaqueIdSchema,
    checkoutUrl: z.string().url(),
    expiresAt: IsoUtcSchema
  })
  .strict();
export type CheckoutSessionResponse = z.infer<typeof CheckoutSessionResponseSchema>;

export const POST_CHECKOUT_SESSION = defineEndpoint({
  method: "POST",
  path: "/api/checkout/session",
  owner: "W3",
  auth: "cart_token",
  idempotencyKey: "required",
  rateLimited: true,
  request: CheckoutSessionRequestSchema,
  response: ApiSuccessSchema(CheckoutSessionResponseSchema),
  errorCodes: [
    ...COMMON_WRITE_ERRORS,
    "UNAUTHENTICATED",
    "INSUFFICIENT_STOCK",
    "PRODUCT_UNAVAILABLE",
    "SHIPPING_UNAVAILABLE",
    "TAX_CONFIG_UNAVAILABLE",
    "CURRENCY_UNSUPPORTED",
    "PRICE_CHANGED",
    "ORDER_NOT_PAYABLE",
    "CHECKOUT_SESSION_FAILED",
    "SESSION_CREATE_FAILED",
    "PAYMENT_PROVIDER_UNAVAILABLE"
  ] as const,
  notes:
    "Core freezes USD OrderPriceSnapshot before Session creation; W3 route only. Idempotency-Key mandatory."
});

/** Only orderId in query; guest_token auth is supplied via a signed HttpOnly/Secure/SameSite host-only cookie (C-09 frozen). */
export const CheckoutResultQuerySchema = z
  .object({
    orderId: OpaqueIdSchema
  })
  .strict();
export type CheckoutResultQuery = z.infer<typeof CheckoutResultQuerySchema>;

export const GET_CHECKOUT_RESULT = defineEndpoint({
  method: "GET",
  path: "/api/checkout/result",
  owner: "W3",
  auth: "guest_token",
  idempotencyKey: "forbidden",
  rateLimited: true,
  request: CheckoutResultQuerySchema,
  response: ApiSuccessSchema(CheckoutResultOrderSchema),
  errorCodes: [
    ...COMMON_READ_RATE_LIMITED_ERRORS,
    "UNAUTHENTICATED",
    "FORBIDDEN",
    "NOT_FOUND"
  ] as const,
  notes:
    "Read-only minimal DTO; auth guest_token from signed HttpOnly/Secure/SameSite host-only cookie (never body/query); payment status driven solely by Webhook (C-09 frozen)."
});

export const POST_WEBHOOK_STRIPE = defineEndpoint({
  method: "POST",
  path: "/api/webhooks/stripe",
  owner: "W3",
  auth: "none",
  idempotencyKey: "forbidden",
  rateLimited: false,
  /** Raw Stripe payload parsing schema belongs to W3 packages/integrations. */
  request: z.unknown(),
  response: WebhookResponseSchema,
  errorCodes: [
    "WEBHOOK_SIGNATURE_INVALID",
    "BAD_REQUEST",
    "INTERNAL_ERROR",
    "PAYMENT_PROVIDER_UNAVAILABLE"
  ] as const,
  notes:
    "Raw body signature verification; 4 subscribed events; two-layer dedupe; equality check only, never rewrites snapshot."
});

// ---------------------------------------------------------------------------
// Admin (W4 routes; schemas + service contracts owned by W2)
// ---------------------------------------------------------------------------

export const GET_ADMIN_ME = defineEndpoint({
  method: "GET",
  path: "/api/admin/me",
  owner: "W4",
  auth: "admin_session",
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(AdminMeResponseSchema),
  errorCodes: ["UNAUTHENTICATED", "ACCOUNT_DISABLED", "INTERNAL_ERROR"] as const,
  notes: "Auth.js session read; never returns passwordHash."
});

export const AdminProductListQuerySchema = PaginationQuerySchema.extend({
  status: ProductStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
  categoryId: OpaqueIdSchema.optional()
}).strict();

const VariantInputSchema = z
  .object({
    sku: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    options: z.record(z.string(), z.string()),
    priceMinor: z.number().int().nonnegative(),
    active: z.boolean().default(true)
  })
  .strict();

export const AdminCreateProductInputSchema = z
  .object({
    slug: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().min(1).max(200),
    description: z.string().max(10_000).default(""),
    categoryId: OpaqueIdSchema,
    status: ProductStatusSchema.default("draft"),
    seoTitle: z.string().max(200).optional(),
    seoDescription: z.string().max(500).optional(),
    variants: z.array(VariantInputSchema).min(1)
  })
  .strict();
export type AdminCreateProductInput = z.infer<typeof AdminCreateProductInputSchema>;

export const AdminUpdateProductInputSchema = AdminCreateProductInputSchema.partial().strict();
export type AdminUpdateProductInput = z.infer<typeof AdminUpdateProductInputSchema>;

export const GET_ADMIN_PRODUCTS = defineEndpoint({
  method: "GET",
  path: "/api/admin/products",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: true,
  request: AdminProductListQuerySchema,
  response: ApiSuccessSchema(paginatedSchema(ProductSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Paginated admin catalog including drafts/archived."
});

export const POST_ADMIN_PRODUCTS = defineEndpoint({
  method: "POST",
  path: "/api/admin/products",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminCreateProductInputSchema,
  response: ApiSuccessSchema(ProductSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "CURRENCY_UNSUPPORTED"] as const,
  notes: "Creates product + variants in USD; audit log required."
});

export const GET_ADMIN_PRODUCT_BY_ID = defineEndpoint({
  method: "GET",
  path: "/api/admin/products/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: z.object({ params: IdParamSchema }).strict(),
  response: ApiSuccessSchema(ProductSchema),
  errorCodes: [...ADMIN_READ_ERRORS, "NOT_FOUND"] as const,
  notes: "Admin product detail."
});

export const PATCH_ADMIN_PRODUCT_BY_ID = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/products/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AdminUpdateProductInputSchema }).strict(),
  response: ApiSuccessSchema(ProductSchema),
  errorCodes: [
    ...ADMIN_WRITE_ERRORS,
    "NOT_FOUND",
    "CURRENCY_UNSUPPORTED",
    "ORDER_STATE_CONFLICT"
  ] as const,
  notes: "Price/status updates affect future quotes only; frozen order snapshots unchanged."
});

export const DELETE_ADMIN_PRODUCT_BY_ID = defineEndpoint({
  method: "DELETE",
  path: "/api/admin/products/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema }).strict(),
  response: ApiSuccessSchema(OkResponseSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "ORDER_STATE_CONFLICT"] as const,
  notes: "Archive (status=archived), never physical delete when referenced by orders."
});

export const POST_ADMIN_UPLOADS_PRESIGN = defineEndpoint({
  method: "POST",
  path: "/api/admin/uploads/presign",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: UploadPresignRequestSchema,
  response: ApiSuccessSchema(UploadPresignResponseSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND"] as const,
  notes: "W4 consumes W3 R2 adapter (C-03); short-lived presign, MIME/size/key prefix constrained."
});

export const GET_ADMIN_INVENTORY = defineEndpoint({
  method: "GET",
  path: "/api/admin/inventory",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: AdminInventoryListQuerySchema,
  response: ApiSuccessSchema(paginatedSchema(InventoryItemSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "available = onHand - reserved; consistent with storefront."
});

export const PATCH_ADMIN_INVENTORY = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/inventory/[variantId]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z
    .object({ params: VariantIdParamSchema, body: AdminAdjustInventoryInputSchema })
    .strict(),
  response: ApiSuccessSchema(InventoryItemSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "ORDER_STATE_CONFLICT"] as const,
  notes: "onHand must not be lowered below reserved; adjustment reason audited."
});

export const GET_ADMIN_ORDERS = defineEndpoint({
  method: "GET",
  path: "/api/admin/orders",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: AdminOrderListQuerySchema,
  response: ApiSuccessSchema(paginatedSchema(OrderSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Includes order PII only for authorized admin sessions."
});

export const GET_ADMIN_ORDER_BY_ID = defineEndpoint({
  method: "GET",
  path: "/api/admin/orders/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: z.object({ params: IdParamSchema }).strict(),
  response: ApiSuccessSchema(OrderSchema),
  errorCodes: [...ADMIN_READ_ERRORS, "NOT_FOUND"] as const,
  notes: "Frozen price snapshot read-only."
});

export const POST_ADMIN_ORDER_SHIP = defineEndpoint({
  method: "POST",
  path: "/api/admin/orders/[id]/ship",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "required",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: ShipOrderInputSchema }).strict(),
  response: ApiSuccessSchema(OrderSchema),
  errorCodes: [
    ...ADMIN_WRITE_ERRORS,
    "NOT_FOUND",
    "ORDER_STATE_CONFLICT",
    "ORDER_NOT_PAYABLE"
  ] as const,
  notes:
    "Writes Shipment + status=shipped + shipped outbox in one transaction; Idempotency-Key required."
});

export const POST_ADMIN_ORDER_NOTES = defineEndpoint({
  method: "POST",
  path: "/api/admin/orders/[id]/notes",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AddOrderNoteInputSchema }).strict(),
  response: ApiSuccessSchema(OkResponseSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND"] as const,
  notes: "Appends audited internal note; never alters frozen amounts."
});

export const AdminReconciliationQuerySchema = PaginationQuerySchema.extend({
  orderId: OpaqueIdSchema.optional(),
  status: ReconciliationStatusSchema.optional()
}).strict();
export type AdminReconciliationQuery = z.infer<typeof AdminReconciliationQuerySchema>;

export const ResolveReconciliationInputSchema = z
  .object({ resolutionSummary: z.string().trim().min(1).max(1000) })
  .strict();

export const GET_ADMIN_RECONCILIATION = defineEndpoint({
  method: "GET",
  path: "/api/admin/reconciliation",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: AdminReconciliationQuerySchema,
  response: ApiSuccessSchema(paginatedSchema(PaymentReconciliationCaseSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Lists payment mismatch cases; never drives order amount modifications."
});

export const POST_ADMIN_RECONCILIATION_RESOLVE = defineEndpoint({
  method: "POST",
  path: "/api/admin/reconciliation/[id]/resolve",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["admin"],
  idempotencyKey: "required",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: ResolveReconciliationInputSchema }).strict(),
  response: ApiSuccessSchema(PaymentReconciliationCaseSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "ORDER_STATE_CONFLICT"] as const,
  notes:
    "MVP refunds are manual in Stripe Dashboard only; backend has no fund-call API and records Webhook/reconciliation plus audit only, never auto-restocking inventory (C-06 frozen). Manual closure after offline refund/review; audit required."
});

export const GET_ADMIN_COUPONS = defineEndpoint({
  method: "GET",
  path: "/api/admin/coupons",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: PaginationQuerySchema,
  response: ApiSuccessSchema(paginatedSchema(CouponSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Coupon list with usage/reserved counters."
});

export const POST_ADMIN_COUPONS = defineEndpoint({
  method: "POST",
  path: "/api/admin/coupons",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminCreateCouponInputSchema,
  response: ApiSuccessSchema(CouponSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "COUPON_INVALID"] as const,
  notes: "Rule validation in core; normalized unique code; audit."
});

export const PATCH_ADMIN_COUPON_BY_ID = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/coupons/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AdminUpdateCouponInputSchema }).strict(),
  response: ApiSuccessSchema(CouponSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "COUPON_NOT_FOUND", "COUPON_INVALID"] as const,
  notes:
    "Prefer disable over physical delete; existing order coupon snapshots unchanged. Call site MUST run assertCouponUpdateInterval on existing + patch (COUPON_INVALID)."
});

/**
 * Versioned config patches: referenced versions are immutable; changes create a new version or disable.
 * effectiveTo alone cannot be validated against persisted effectiveFrom; all call sites MUST run
 * assertMergedEffectiveInterval (from @lumora/core/server) on existing + patch, mapping to VALIDATION_ERROR.
 */
export const AdminVersionedConfigPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    effectiveTo: IsoUtcSchema.nullable().optional(),
    version: z.string().min(1).max(64).optional()
  })
  .strict()
  .refine(
    (v) => v.enabled !== undefined || v.effectiveTo !== undefined || v.version !== undefined,
    {
      message: "At least one field must be provided"
    }
  );

export const GET_ADMIN_SHIPPING_ZONES = defineEndpoint({
  method: "GET",
  path: "/api/admin/shipping/zones",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(z.array(ShippingZoneSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Shipping config read (C-04)."
});

export const POST_ADMIN_SHIPPING_ZONE = defineEndpoint({
  method: "POST",
  path: "/api/admin/shipping/zones",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminUpsertShippingZoneInputSchema,
  response: ApiSuccessSchema(ShippingZoneSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "SHIPPING_UNAVAILABLE"] as const,
  notes: "Creates new version; unique zone match by priority; audit."
});

export const PATCH_ADMIN_SHIPPING_ZONE = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/shipping/zones/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AdminVersionedConfigPatchSchema }).strict(),
  response: ApiSuccessSchema(ShippingZoneSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "ORDER_STATE_CONFLICT"] as const,
  notes:
    "Referenced versions cannot be edited in place; disable or create new version. Call site MUST run assertMergedEffectiveInterval on existing + patch (VALIDATION_ERROR)."
});

export const GET_ADMIN_SHIPPING_RULES = defineEndpoint({
  method: "GET",
  path: "/api/admin/shipping/rules",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(z.array(ShippingRuleSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Shipping rules read."
});

export const POST_ADMIN_SHIPPING_RULE = defineEndpoint({
  method: "POST",
  path: "/api/admin/shipping/rules",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminUpsertShippingRuleInputSchema,
  response: ApiSuccessSchema(ShippingRuleSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "SHIPPING_UNAVAILABLE"] as const,
  notes: "USD integer rates; free shipping threshold on post-discount merchandise subtotal."
});

export const PATCH_ADMIN_SHIPPING_RULE = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/shipping/rules/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AdminVersionedConfigPatchSchema }).strict(),
  response: ApiSuccessSchema(ShippingRuleSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "ORDER_STATE_CONFLICT"] as const,
  notes:
    "Referenced versions immutable; changes apply to future quotes only. Call site MUST run assertMergedEffectiveInterval on existing + patch (VALIDATION_ERROR)."
});

export const GET_ADMIN_TAX_SETTINGS = defineEndpoint({
  method: "GET",
  path: "/api/admin/tax/settings",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(TaxSettingsSchema),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Single authoritative taxMode per environment (C-04)."
});

export const PATCH_ADMIN_TAX_SETTINGS = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/tax/settings",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminUpdateTaxSettingsInputSchema,
  response: ApiSuccessSchema(TaxSettingsSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "TAX_CONFIG_UNAVAILABLE"] as const,
  notes: "Mode switch affects new quotes/snapshots only; no double taxation."
});

export const GET_ADMIN_TAX_RATES = defineEndpoint({
  method: "GET",
  path: "/api/admin/tax/rates",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(z.array(TaxRateRuleSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Manual tax rate table (effective only in manual mode)."
});

export const POST_ADMIN_TAX_RATE = defineEndpoint({
  method: "POST",
  path: "/api/admin/tax/rates",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminUpsertTaxRateRuleInputSchema,
  response: ApiSuccessSchema(TaxRateRuleSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "TAX_CONFIG_UNAVAILABLE"] as const,
  notes: "rateBp integer 0..10000; explicit 0% requires a 0 rate row, never silent fallback."
});

export const PATCH_ADMIN_TAX_RATE = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/tax/rates/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["operator", "admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AdminVersionedConfigPatchSchema }).strict(),
  response: ApiSuccessSchema(TaxRateRuleSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "ORDER_STATE_CONFLICT"] as const,
  notes:
    "Referenced versions immutable; create new version instead. Call site MUST run assertMergedEffectiveInterval on existing + patch (VALIDATION_ERROR)."
});

export const GET_ADMIN_EXCHANGE_RATES = defineEndpoint({
  method: "GET",
  path: "/api/admin/exchange-rates",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(z.array(ExchangeRateSchema)),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "Display-only rates (C-08); base USD, quote EUR/GBP."
});

export const POST_ADMIN_EXCHANGE_RATE = defineEndpoint({
  method: "POST",
  path: "/api/admin/exchange-rates",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: AdminUpsertExchangeRateInputSchema,
  response: ApiSuccessSchema(ExchangeRateSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "CURRENCY_UNSUPPORTED"] as const,
  notes: "New version only; at most one active rate per (USD, quoteCurrency) at any instant."
});

export const PATCH_ADMIN_EXCHANGE_RATE = defineEndpoint({
  method: "PATCH",
  path: "/api/admin/exchange-rates/[id]",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["admin"],
  idempotencyKey: "optional",
  rateLimited: true,
  request: z.object({ params: IdParamSchema, body: AdminUpdateExchangeRateInputSchema }).strict(),
  response: ApiSuccessSchema(ExchangeRateSchema),
  errorCodes: [...ADMIN_WRITE_ERRORS, "NOT_FOUND", "CURRENCY_UNSUPPORTED"] as const,
  notes:
    "Disable or set effectiveTo; never rewrite historical rate values. Call site MUST run assertMergedEffectiveInterval on existing + patch (VALIDATION_ERROR)."
});

export const GET_ADMIN_DASHBOARD = defineEndpoint({
  method: "GET",
  path: "/api/admin/dashboard",
  owner: "W4",
  auth: "admin_session",
  adminRoles: ["read_only", "operator", "admin"],
  idempotencyKey: "forbidden",
  rateLimited: false,
  request: EmptyQuerySchema,
  response: ApiSuccessSchema(DashboardSummarySchema),
  errorCodes: ADMIN_READ_ERRORS,
  notes: "UTC paid-order basis, USD amounts, low-stock list; no full customer PII."
});

/** All business endpoint contracts (excludes /health per C-02). */
export const ENDPOINT_CONTRACTS = [
  GET_PRODUCTS,
  GET_PRODUCT_BY_SLUG,
  GET_CATEGORIES,
  GET_CART,
  POST_CART_ITEMS,
  PATCH_CART_ITEM,
  DELETE_CART_ITEM,
  POST_CART_COUPON,
  DELETE_CART_COUPON,
  POST_CART_QUOTE,
  POST_CHECKOUT_SESSION,
  GET_CHECKOUT_RESULT,
  POST_WEBHOOK_STRIPE,
  GET_ADMIN_ME,
  GET_ADMIN_PRODUCTS,
  POST_ADMIN_PRODUCTS,
  GET_ADMIN_PRODUCT_BY_ID,
  PATCH_ADMIN_PRODUCT_BY_ID,
  DELETE_ADMIN_PRODUCT_BY_ID,
  POST_ADMIN_UPLOADS_PRESIGN,
  GET_ADMIN_INVENTORY,
  PATCH_ADMIN_INVENTORY,
  GET_ADMIN_ORDERS,
  GET_ADMIN_ORDER_BY_ID,
  POST_ADMIN_ORDER_SHIP,
  POST_ADMIN_ORDER_NOTES,
  GET_ADMIN_RECONCILIATION,
  POST_ADMIN_RECONCILIATION_RESOLVE,
  GET_ADMIN_COUPONS,
  POST_ADMIN_COUPONS,
  PATCH_ADMIN_COUPON_BY_ID,
  GET_ADMIN_SHIPPING_ZONES,
  POST_ADMIN_SHIPPING_ZONE,
  PATCH_ADMIN_SHIPPING_ZONE,
  GET_ADMIN_SHIPPING_RULES,
  POST_ADMIN_SHIPPING_RULE,
  PATCH_ADMIN_SHIPPING_RULE,
  GET_ADMIN_TAX_SETTINGS,
  PATCH_ADMIN_TAX_SETTINGS,
  GET_ADMIN_TAX_RATES,
  POST_ADMIN_TAX_RATE,
  PATCH_ADMIN_TAX_RATE,
  GET_ADMIN_EXCHANGE_RATES,
  POST_ADMIN_EXCHANGE_RATE,
  PATCH_ADMIN_EXCHANGE_RATE,
  GET_ADMIN_DASHBOARD
] as const;

export function fullEndpointPath(path: string): string {
  return `${API_VERSION_PREFIX}${path}`;
}

export function findEndpointContract(method: HttpMethod, path: string) {
  return ENDPOINT_CONTRACTS.find((e) => e.method === method && fullEndpointPath(e.path) === path);
}

export type PaginatedResponse<T> = ApiSuccess<Paginated<T>>;
