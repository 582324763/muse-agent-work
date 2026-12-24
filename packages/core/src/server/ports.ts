import type { PaginationQuery } from "../contracts/common.js";
import type { AddCartItemInput, Cart, UpdateCartItemInput } from "../contracts/cart.js";
import type {
  Category,
  Product,
  ProductDetail,
  ProductListItem,
  ProductListQuery,
  UploadPresignRequest,
  UploadPresignResponse
} from "../contracts/catalog.js";
import type {
  AdminCreateCouponInput,
  AdminUpdateCouponInput,
  ApplyCouponInput,
  Coupon
} from "../contracts/coupon.js";
import type {
  AdminCreateProductInput,
  AdminUpdateProductInput,
  AdminReconciliationQuery,
  CheckoutSessionRequest,
  QuoteCartRequest
} from "../contracts/endpoints.js";
import type { ExchangeRate } from "../contracts/exchange-rate.js";
import type {
  AdminMeResponse,
  AuditLog,
  AuditLogQuery,
  DashboardSummary,
  EmailOutbox,
  EmailTemplate,
  IdempotencyRecord,
  IdempotencyScopeType
} from "../contracts/identity.js";
import type {
  AdminAdjustInventoryInput,
  AdminInventoryListQuery,
  InventoryItem
} from "../contracts/inventory.js";
import type { AdminOrderListQuery, Order, OrderAddress } from "../contracts/order.js";
import type { NormalizedWebhookEvent, PaymentReconciliationCase } from "../contracts/payment.js";
import type {
  PriceQuote,
  ShippingDestination,
  ShippingRule,
  ShippingZone,
  TaxEstimateProvider,
  TaxEstimateRequest,
  TaxEstimateResult,
  TaxRateRule,
  TaxSettings
} from "../contracts/pricing.js";
import type { IdempotencyAction } from "./idempotency.js";
import type { WebhookDecisionInput, WebhookOutcome } from "./state-machine.js";

export type { TaxEstimateProvider, TaxEstimateRequest, TaxEstimateResult };

/**
 * Use-case and repository port contracts (ADR §3, §5.7.2, §5.7.3).
 * Implementation is W2 T103/T104; W3 implements TaxEstimateProvider/R2/email adapters in
 * packages/integrations; W4 consumes admin use cases without directly writing packages/db.
 * Transaction boundaries are marked on each use case; all interactive transactions must
 * be verified with the driver selected in T103 (ADR §2.3).
 * Scheduler triggers for expiry cleanup belong to W3/T306 (C-05); core exposes only the
 * deterministic entry points below, never a background timer.
 */

export interface UnitOfWork {
  /** Interactive transaction with row locks / conditional updates for inventory, coupons, idempotency, webhooks. */
  runInTransaction<T>(work: () => Promise<T>): Promise<T>;
}

export interface CatalogPort {
  listProducts(
    query: ProductListQuery
  ): Promise<{ items: ProductListItem[]; page: number; pageSize: number; total: number }>;
  getProductBySlug(slug: string): Promise<ProductDetail | null>;
  listCategories(): Promise<Category[]>;
  createProduct(input: AdminCreateProductInput): Promise<Product>;
  updateProduct(id: string, input: AdminUpdateProductInput): Promise<Product>;
  archiveProduct(id: string): Promise<void>;
}

export interface CartPort {
  getCart(cartTokenHash: string): Promise<Cart>;
  addItem(cartTokenHash: string, input: AddCartItemInput): Promise<Cart>;
  updateItem(cartTokenHash: string, variantId: string, input: UpdateCartItemInput): Promise<Cart>;
  removeItem(cartTokenHash: string, variantId: string): Promise<Cart>;
  /**
   * Coupon quota concurrency: reserve inside UnitOfWork with an atomic conditional update
   * `reservedCount + usedCount < usageLimit` (one coupon per order, no stacking per C-06 draft);
   * a losing concurrent request returns COUPON_USAGE_LIMIT_REACHED, never over-reserves.
   */
  applyCoupon(cartTokenHash: string, input: ApplyCouponInput): Promise<Cart>;
  removeCoupon(cartTokenHash: string): Promise<Cart>;
  /** Release expired coupon reservations; called by the W3/T306 expiry scheduler (C-05). */
  releaseExpiredCouponReservations(now: string): Promise<number>;
  /** Server-side recomputation using active versioned configuration; no client-supplied amounts. */
  quoteCart(
    cartTokenHash: string,
    input: QuoteCartRequest,
    taxEstimator?: TaxEstimateProvider
  ): Promise<PriceQuote>;
}

export interface PricingConfigPort {
  getShippingZones(): Promise<ShippingZone[]>;
  getShippingRules(): Promise<ShippingRule[]>;
  getTaxSettings(): Promise<TaxSettings>;
  getTaxRateRules(): Promise<TaxRateRule[]>;
  /** Versioned writes: referenced versions are immutable; changes create a new version and emit AuditLog. */
  upsertShippingZone(
    input: Omit<ShippingZone, "id" | "updatedBy" | "updatedAt">
  ): Promise<ShippingZone>;
  upsertShippingRule(
    input: Omit<ShippingRule, "id" | "updatedBy" | "updatedAt">
  ): Promise<ShippingRule>;
  updateTaxSettings(
    input: Omit<TaxSettings, "id" | "updatedBy" | "updatedAt">
  ): Promise<TaxSettings>;
  upsertTaxRateRule(
    input: Omit<TaxRateRule, "id" | "updatedBy" | "updatedAt">
  ): Promise<TaxRateRule>;
}

export interface ExchangeRatePort {
  listRates(): Promise<ExchangeRate[]>;
  upsertRate(rate: Omit<ExchangeRate, "id" | "updatedAt">): Promise<ExchangeRate>;
  disableRate(id: string, effectiveTo: string): Promise<ExchangeRate>;
}

export interface InventoryPort {
  /** All mutations are atomic with conditional updates: available = onHand - reserved >= 0. */
  reserve(
    orderId: string,
    lines: readonly { variantId: string; quantity: number }[],
    expiresAt: string
  ): Promise<void>;
  commit(orderId: string): Promise<void>;
  release(orderId: string): Promise<void>;
  listItems(
    query: AdminInventoryListQuery
  ): Promise<{ items: InventoryItem[]; page: number; pageSize: number; total: number }>;
  adjustOnHand(variantId: string, input: AdminAdjustInventoryInput): Promise<InventoryItem>;
  /** Release expired inventory reservations; called by the W3/T306 expiry scheduler (C-05). */
  cleanupExpiredReservations(now: string): Promise<number>;
}

export interface OrderPort {
  /**
   * Transaction: validate cart + stock + coupon + pricing config version -> freeze USD
   * OrderPriceSnapshot and line items -> reserve inventory -> reserve coupon -> write
   * IdempotencyRecord. MUST complete before W3 creates the Stripe Checkout Session.
   */
  createPendingOrderWithSnapshot(params: {
    cartTokenHash: string;
    request: CheckoutSessionRequest;
    idempotencyRecordId: string;
    taxEstimator?: TaxEstimateProvider;
  }): Promise<Order>;
  getOrderById(id: string): Promise<Order | null>;
  listOrders(
    query: AdminOrderListQuery
  ): Promise<{ items: Order[]; page: number; pageSize: number; total: number }>;
  /** Transaction: conditional status update + inventory/coupon release; idempotent. */
  cancelExpiredOrder(orderId: string): Promise<Order | null>;
  /** Batch entry point for the W3/T306 expiry scheduler (C-05); each id is cancelled via cancelExpiredOrder. */
  listExpiredPendingOrderIds(now: string, limit: number): Promise<string[]>;
  /**
   * Transaction: classify snapshot equality BEFORE entering the state machine
   * (`classifyWebhookEventMismatch` / `classifySnapshotMismatch`, ADR §5.6.2/§5.7.4) ->
   * layer-1 event dedupe + layer-2 payment dedupe -> (paid) commit stock, redeem coupon,
   * email outbox; or PaymentReconciliationCase with NO Order/snapshot/inventory/coupon/email mutation.
   */
  processWebhookEvent(
    event: NormalizedWebhookEvent,
    decision: WebhookDecisionInput
  ): Promise<WebhookOutcome>;
  /** Transaction: shipment + status=shipped + shipped outbox + audit. Backend cannot alter frozen amounts. */
  markShipped(
    orderId: string,
    input: { carrier: string; trackingNumber: string; operatorId: string; requestId: string }
  ): Promise<Order>;
  /** Transaction: refund ledger by (provider, providerRefundId), cumulative USD check, no snapshot rewrite. */
  applyRefund(event: Extract<NormalizedWebhookEvent, { type: "charge.refunded" }>): Promise<void>;
  appendNote(orderId: string, note: string, operatorId: string, requestId: string): Promise<void>;
}

export interface PaymentReconciliationPort {
  listCases(
    query: AdminReconciliationQuery
  ): Promise<{ items: PaymentReconciliationCase[]; page: number; pageSize: number; total: number }>;
  resolveCase(
    id: string,
    resolutionSummary: string,
    actorId: string,
    requestId: string
  ): Promise<PaymentReconciliationCase>;
}

export interface IdempotencyPort {
  /** Atomic INSERT of `processing` record under composite unique key before any side effect. */
  acquire(params: {
    scopeType: IdempotencyScopeType;
    scopeId: string;
    method: string;
    normalizedRoute: string;
    key: string;
    requestHash: string;
    now: string;
    expiresAt: string;
  }): Promise<{ record: IdempotencyRecord; decision: IdempotencyAction }>;
  markSucceeded(
    id: string,
    responseStatus: number,
    responseBodySafeSnapshot: string,
    resourceId: string
  ): Promise<void>;
  markFailed(id: string): Promise<void>;
  cleanupExpired(now: string): Promise<number>;
}

export interface EmailOutboxPort {
  /** Enqueue deduped outbox entry (dedupeKey unique) in the same business transaction; Webhook replay never re-enqueues. */
  enqueue(entry: {
    template: EmailTemplate;
    orderId: string;
    recipient: string;
    dedupeKey: string;
  }): Promise<EmailOutbox>;
  listByOrderId(orderId: string): Promise<EmailOutbox[]>;
  /** Claim pending entries for delivery by the sender worker; no business side effects. */
  listPending(limit: number): Promise<EmailOutbox[]>;
  markSent(id: string, providerMessageId: string): Promise<EmailOutbox>;
  /** Renamed from markFailed to avoid an incompatible overload clash with IdempotencyPort.markFailed in CoreUseCases. */
  markDeliveryFailed(id: string, errorSafeSummary: string): Promise<EmailOutbox>;
}

export interface AdminPort {
  getMe(adminUserId: string): Promise<AdminMeResponse>;
  getDashboard(dateUtc: string): Promise<DashboardSummary>;
  presignUpload(input: UploadPresignRequest): Promise<UploadPresignResponse>;
  listCoupons(
    query: PaginationQuery
  ): Promise<{ items: Coupon[]; page: number; pageSize: number; total: number }>;
  createCoupon(input: AdminCreateCouponInput): Promise<Coupon>;
  updateCoupon(id: string, input: AdminUpdateCouponInput): Promise<Coupon>;
  /** Prefer disable over physical delete; existing order coupon snapshots stay unchanged. */
  disableCoupon(id: string, actorId: string, requestId: string): Promise<Coupon>;
  /** Audit log: actor, action, entity, safe before/after summaries, requestId. Never logs secrets/PII/password. */
  writeAuditLog(entry: {
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    beforeSafeSummary?: Record<string, string>;
    afterSafeSummary?: Record<string, string>;
    requestId: string;
  }): Promise<void>;
  listAuditLogs(
    query: AuditLogQuery
  ): Promise<{ items: AuditLog[]; page: number; pageSize: number; total: number }>;
}

export interface CoreUseCases
  extends CatalogPort,
    CartPort,
    PricingConfigPort,
    ExchangeRatePort,
    InventoryPort,
    OrderPort,
    PaymentReconciliationPort,
    IdempotencyPort,
    EmailOutboxPort,
    AdminPort {
  readonly uow: UnitOfWork;
}

export interface ShippingRateConfigReader {
  resolveDestination(address: OrderAddress): ShippingDestination;
}

/**
 * Pending Codex decisions that affect contract placeholders (see docs/architecture-draft.md §7).
 * C-03 (W4 Admin reuses W2 core services and W3 R2 adapter) is already reflected in the
 * AdminPort/CatalogPort/CartPort doc comments; C-12 (analytics scripts / Cookie consent)
 * is W5 scope and out of core scope, so neither gets a placeholder entry here.
 */
export const CONTRACT_PLACEHOLDERS = {
  C_01: "packages/core/src/order-state/** owned by W2 unless Codex grants an explicit exception list",
  C_02: "API_VERSION_PREFIX='' and /health excluded from core (W5+Codex)",
  C_04: "TaxMode manual|stripe_tax; two-layer config schemas defined, active mode per environment pending Codex",
  C_05: "reserve->commit->release and 30min expiry; scheduler implementation pending Codex",
  C_06: "one coupon per order, no stacking; refund initiation: Stripe Dashboard recommended by ADR draft vs Admin API option — pending Codex (C-06)",
  C_07: "AdminRole matrix & Auth.js session strategy pending Codex",
  C_08: "ExchangeRate versioned USD->EUR/GBP display-only table; display rate source pending Codex",
  C_09: "guestToken / checkout result authorization placeholder pending Codex",
  C_10: "EmailOutbox & idempotency/webhook tables pending Codex approval",
  C_11: "admin cookie domain & migration executor pending Codex",
  C_13: "contract v1 freeze pending Codex final approval"
} as const;
