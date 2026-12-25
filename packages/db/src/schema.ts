import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";

/**
 * Lumora T103 Drizzle schema — bound to frozen contract @lumora/core@0.2.0-contract-v2.
 *
 * Covers all 31 tables, 22 PostgreSQL enums, every column, PK/FK, unique/index
 * and CHECK invariant from migrations/0001_initial_schema.sql. The canonical SQL
 * migration remains authoritative for database objects Drizzle 0.38 cannot express
 * declaratively: PL/pgSQL immutability triggers, the `EXCLUDE USING gist` overlap
 * exclusion on exchange_rates, and inherited PG* env scrubbing in db-env.mjs.
 *
 * Invariants (C-01/04/06/07/08/09, P0-1, P1-1):
 * - USD-only settlement money on every monetary table; FX rates are display-only.
 * - Frozen OrderPriceSnapshot v1 and immutable order facts; LM-YYYYMMDD-NNNN numbers.
 * - Versioned shipping/tax/pricing/FX config with one enabled tax mode per environment.
 * - Manual tax authority stays in core/server; no DB-side tax calculation.
 * - Two-layer webhook dedupe, idempotency keys, append-only audit/outbox/events.
 * - C-06: refunds are recorded facts only; funds movement is Stripe Dashboard manual,
 *   never initiated by this DAL, and never auto-replenishes inventory.
 */

// ---------------------------------------------------------------------------
// Enumerations (mirror @lumora/core/contracts zod enums exactly)
// ---------------------------------------------------------------------------

export const lumProductStatus = pgEnum("lum_product_status", ["draft", "active", "archived"]);
export const lumCouponType = pgEnum("lum_coupon_type", ["fixed", "percentage", "free_shipping"]);
export const lumCouponRedemptionStatus = pgEnum("lum_coupon_redemption_status", [
  "reserved",
  "committed",
  "released"
]);
export const lumInventoryReservationStatus = pgEnum("lum_inventory_reservation_status", [
  "reserved",
  "committed",
  "released"
]);
export const lumInventoryMovementReason = pgEnum("lum_inventory_movement_reason", [
  "reserve",
  "commit",
  "release",
  "admin_adjust",
  "seed",
  "reconcile"
]);
export const lumOrderStatus = pgEnum("lum_order_status", [
  "pending_payment",
  "paid",
  "shipped",
  "cancelled",
  "refunded"
]);
export const lumOrderEventType = pgEnum("lum_order_event_type", [
  "created",
  "paid",
  "payment_failed",
  "cancelled",
  "shipped",
  "refund_partial",
  "refunded",
  "reconciliation_opened"
]);
export const lumTaxMode = pgEnum("lum_tax_mode", ["manual", "stripe_tax"]);
export const lumPaymentProvider = pgEnum("lum_payment_provider", ["stripe", "paypal"]);
export type PaymentProvider = (typeof lumPaymentProvider.enumValues)[number];
export const lumPaymentStatus = pgEnum("lum_payment_status", [
  "pending",
  "paid",
  "failed",
  "partially_refunded",
  "refunded"
]);
export const lumPaymentAttemptStatus = pgEnum("lum_payment_attempt_status", [
  "pending",
  "succeeded",
  "failed"
]);
export const lumWebhookEventType = pgEnum("lum_webhook_event_type", [
  "checkout.session.completed",
  "payment_intent.payment_failed",
  "checkout.session.expired",
  "charge.refunded",
  "payment_intent.succeeded",
  "unknown"
]);
export const lumWebhookProcessingStatus = pgEnum("lum_webhook_processing_status", [
  "received",
  "processing",
  "processed",
  "failed",
  "ignored",
  "duplicate_noop"
]);
export const lumRefundStatus = pgEnum("lum_refund_status", [
  "pending",
  "succeeded",
  "failed",
  "canceled"
]);
export const lumMismatchType = pgEnum("lum_mismatch_type", [
  "amount_mismatch",
  "currency_mismatch",
  "order_mismatch",
  "late_payment",
  "duplicate_payment",
  "unmatched",
  "refund_exceeds_paid"
]);
export const lumReconciliationStatus = pgEnum("lum_reconciliation_status", [
  "open",
  "reviewing",
  "resolved"
]);
export const lumAdminRole = pgEnum("lum_admin_role", ["read_only", "operator", "admin"]);
export const lumEmailTemplate = pgEnum("lum_email_template", [
  "order_confirmation",
  "shipped",
  "refund"
]);
export const lumEmailOutboxStatus = pgEnum("lum_email_outbox_status", [
  "pending",
  "sent",
  "failed",
  "canceled"
]);
export const lumIdempotencyScopeType = pgEnum("lum_idempotency_scope_type", [
  "cart",
  "checkout",
  "admin"
]);
export const lumIdempotencyMethod = pgEnum("lum_idempotency_method", [
  "POST",
  "PATCH",
  "PUT",
  "DELETE"
]);
export const lumIdempotencyStatus = pgEnum("lum_idempotency_status", [
  "processing",
  "succeeded",
  "failed"
]);

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    slugFormat: check("categories_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'`),
    nameLength: check("categories_name_length", sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    descriptionLength: check(
      "categories_description_length",
      sql`char_length(${t.description}) <= 2000`
    ),
    sortOrderNonnegative: check("categories_sort_order_nonnegative", sql`${t.sortOrder} >= 0`)
  })
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id),
    status: lumProductStatus("status").notNull().default("draft"),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    categoryStatusIdx: index("products_category_status_idx").on(t.categoryId, t.status),
    slugFormat: check("products_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'`),
    titleLength: check("products_title_length", sql`char_length(${t.title}) BETWEEN 1 AND 200`),
    descriptionLength: check(
      "products_description_length",
      sql`char_length(${t.description}) <= 10000`
    ),
    seoTitleLength: check("products_seo_title_length", sql`char_length(${t.seoTitle}) <= 200`),
    seoDescriptionLength: check(
      "products_seo_description_length",
      sql`char_length(${t.seoDescription}) <= 500`
    )
  })
);

export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    r2Key: text("r2_key").notNull(),
    url: text("url").notNull(),
    alt: text("alt").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0)
  },
  (t) => ({
    productSortIdx: index("product_images_product_sort_idx").on(t.productId, t.sortOrder),
    r2KeyLength: check(
      "product_images_r2_key_length",
      sql`char_length(${t.r2Key}) BETWEEN 1 AND 512`
    ),
    urlLength: check("product_images_url_length", sql`char_length(${t.url}) <= 1024`),
    altLength: check("product_images_alt_length", sql`char_length(${t.alt}) <= 300`),
    sortOrderNonnegative: check("product_images_sort_order_nonnegative", sql`${t.sortOrder} >= 0`)
  })
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    sku: text("sku").notNull().unique(),
    title: text("title").notNull(),
    options: jsonb("options").$type<Record<string, string>>().notNull().default({}),
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    productActiveIdx: index("product_variants_product_active_idx").on(t.productId, t.active),
    skuLength: check("product_variants_sku_length", sql`char_length(${t.sku}) BETWEEN 1 AND 64`),
    titleLength: check(
      "product_variants_title_length",
      sql`char_length(${t.title}) BETWEEN 1 AND 200`
    ),
    optionsObject: check(
      "product_variants_options_object",
      sql`jsonb_typeof(${t.options}) = 'object'`
    ),
    priceNonnegative: check("product_variants_price_nonnegative", sql`${t.priceMinor} >= 0`),
    usdOnly: check("product_variants_currency_usd", sql`${t.currency} = 'USD'`)
  })
);

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export const inventoryItems = pgTable(
  "inventory_items",
  {
    variantId: uuid("variant_id")
      .primaryKey()
      .references(() => productVariants.id),
    sku: text("sku").notNull().unique(),
    onHand: integer("on_hand").notNull(),
    reserved: integer("reserved").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    skuLength: check("inventory_items_sku_length", sql`char_length(${t.sku}) BETWEEN 1 AND 64`),
    onHandNonnegative: check("inventory_items_on_hand_nonnegative", sql`${t.onHand} >= 0`),
    reservedNonnegative: check("inventory_items_reserved_nonnegative", sql`${t.reserved} >= 0`),
    thresholdNonnegative: check(
      "inventory_items_threshold_nonnegative",
      sql`${t.lowStockThreshold} >= 0`
    ),
    availableNonnegative: check(
      "inventory_available_nonnegative",
      sql`${t.onHand} >= ${t.reserved}`
    )
  })
);

export const inventoryReservations = pgTable(
  "inventory_reservations",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id").notNull(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id),
    quantity: integer("quantity").notNull(),
    status: lumInventoryReservationStatus("status").notNull().default("reserved"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    activeUnique: uniqueIndex("inventory_reservations_active_unique")
      .on(t.orderId, t.variantId)
      .where(sql`${t.status} = 'reserved'`),
    expiryIdx: index("inventory_reservations_expiry_idx")
      .on(t.expiresAt)
      .where(sql`${t.status} = 'reserved'`),
    quantityPositive: check("inventory_reservations_quantity_positive", sql`${t.quantity} > 0`)
  })
);

export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: uuid("id").primaryKey(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id),
    deltaOnHand: integer("delta_on_hand").notNull(),
    deltaReserved: integer("delta_reserved").notNull(),
    reason: lumInventoryMovementReason("reason").notNull(),
    orderId: uuid("order_id"),
    actorId: uuid("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    variantIdx: index("inventory_movements_variant_idx").on(t.variantId, sql`${t.createdAt} DESC`)
  })
);

// ---------------------------------------------------------------------------
// Carts & coupons
// ---------------------------------------------------------------------------

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    couponCode: text("coupon_code"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    tokenHashLength: check(
      "carts_token_hash_length",
      sql`char_length(${t.tokenHash}) BETWEEN 1 AND 128`
    ),
    couponCodeLength: check(
      "carts_coupon_code_length",
      sql`char_length(${t.couponCode}) BETWEEN 3 AND 40`
    )
  })
);

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    pk: primaryKey({ columns: [t.cartId, t.variantId] }),
    quantityRange: check("cart_items_quantity_range", sql`${t.quantity} BETWEEN 1 AND 99`)
  })
);

export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").primaryKey(),
    code: text("code").notNull().unique(),
    type: lumCouponType("type").notNull(),
    amountMinor: integer("amount_minor"),
    discountBp: integer("discount_bp"),
    minSubtotalMinor: integer("min_subtotal_minor").notNull().default(0),
    maxDiscountMinor: integer("max_discount_minor"),
    appliesToCategories: jsonb("applies_to_categories").$type<string[] | null>(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    usageLimit: integer("usage_limit"),
    usedCount: integer("used_count").notNull().default(0),
    reservedCount: integer("reserved_count").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    codeFormat: check("coupons_code_format", sql`${t.code} ~ '^[A-Z0-9_-]{3,40}$'`),
    amountNonnegative: check("coupons_amount_nonnegative", sql`${t.amountMinor} >= 0`),
    discountBpRange: check("coupons_discount_bp_range", sql`${t.discountBp} BETWEEN 0 AND 10000`),
    minSubtotalNonnegative: check(
      "coupons_min_subtotal_nonnegative",
      sql`${t.minSubtotalMinor} >= 0`
    ),
    maxDiscountNonnegative: check(
      "coupons_max_discount_nonnegative",
      sql`${t.maxDiscountMinor} >= 0`
    ),
    appliesToCategoriesShape: check(
      "coupons_applies_to_categories_shape",
      sql`${t.appliesToCategories} IS NULL OR jsonb_typeof(${t.appliesToCategories}) = 'array'`
    ),
    usageLimitPositive: check(
      "coupons_usage_limit_positive",
      sql`${t.usageLimit} IS NULL OR ${t.usageLimit} > 0`
    ),
    usedCountNonnegative: check("coupons_used_count_nonnegative", sql`${t.usedCount} >= 0`),
    reservedCountNonnegative: check(
      "coupons_reserved_count_nonnegative",
      sql`${t.reservedCount} >= 0`
    ),
    interval: check("coupons_interval", sql`${t.startsAt} < ${t.endsAt}`),
    quota: check(
      "coupons_quota",
      sql`${t.usageLimit} IS NULL OR ${t.usedCount} + ${t.reservedCount} <= ${t.usageLimit}`
    ),
    ruleShape: check(
      "coupons_rule_shape",
      sql`(${t.type} = 'fixed' AND ${t.amountMinor} IS NOT NULL AND ${t.discountBp} IS NULL)
          OR (${t.type} = 'percentage' AND ${t.discountBp} IS NOT NULL AND ${t.amountMinor} IS NULL)
          OR (${t.type} = 'free_shipping' AND ${t.amountMinor} IS NULL AND ${t.discountBp} IS NULL)`
    )
  })
);

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: uuid("id").primaryKey(),
    couponCode: text("coupon_code").notNull(),
    cartId: uuid("cart_id").references(() => carts.id),
    orderId: uuid("order_id"),
    discountMinor: integer("discount_minor").notNull(),
    currency: text("currency").notNull(),
    status: lumCouponRedemptionStatus("status").notNull().default("reserved"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    // C-06: one coupon per order, no stacking.
    activeOrderUnique: uniqueIndex("coupon_redemptions_active_order_unique")
      .on(t.orderId)
      .where(sql`${t.status} IN ('reserved', 'committed') AND ${t.orderId} IS NOT NULL`),
    activeCartUnique: uniqueIndex("coupon_redemptions_active_cart_unique")
      .on(t.cartId)
      .where(sql`${t.status} = 'reserved' AND ${t.cartId} IS NOT NULL`),
    expiryIdx: index("coupon_redemptions_expiry_idx")
      .on(t.expiresAt)
      .where(sql`${t.status} = 'reserved'`),
    discountNonnegative: check(
      "coupon_redemptions_discount_nonnegative",
      sql`${t.discountMinor} >= 0`
    ),
    usdOnly: check("coupon_redemptions_currency_usd", sql`${t.currency} = 'USD'`)
  })
);

// ---------------------------------------------------------------------------
// Versioned pricing, shipping & tax configuration (C-04) + display-only FX (C-08)
// ---------------------------------------------------------------------------

export const shippingZones = pgTable(
  "shipping_zones",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    countries: text("countries").array().notNull(),
    subdivisions: text("subdivisions").array(),
    postalPrefixes: text("postal_prefixes").array(),
    priority: integer("priority").notNull().default(0),
    enabled: boolean("enabled").notNull().default(true),
    version: text("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    nameLength: check("shipping_zones_name_length", sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    countriesNonempty: check(
      "shipping_zones_countries_nonempty",
      sql`array_length(${t.countries}, 1) >= 1`
    ),
    priorityNonnegative: check("shipping_zones_priority_nonnegative", sql`${t.priority} >= 0`),
    versionLength: check(
      "shipping_zones_version_length",
      sql`char_length(${t.version}) BETWEEN 1 AND 64`
    ),
    interval: check(
      "shipping_zones_interval",
      sql`${t.effectiveTo} IS NULL OR ${t.effectiveFrom} < ${t.effectiveTo}`
    )
  })
);

export const shippingRules = pgTable(
  "shipping_rules",
  {
    id: uuid("id").primaryKey(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => shippingZones.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    fixedRateMinor: integer("fixed_rate_minor").notNull(),
    currency: text("currency").notNull(),
    freeShippingThresholdMinor: integer("free_shipping_threshold_minor"),
    enabled: boolean("enabled").notNull().default(true),
    version: text("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    zoneCodeVersionUnique: uniqueIndex("shipping_rules_zone_code_version_unique").on(
      t.zoneId,
      t.code,
      t.version
    ),
    codeLength: check("shipping_rules_code_length", sql`char_length(${t.code}) BETWEEN 1 AND 64`),
    nameLength: check("shipping_rules_name_length", sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    fixedRateNonnegative: check(
      "shipping_rules_fixed_rate_nonnegative",
      sql`${t.fixedRateMinor} >= 0`
    ),
    usdOnly: check("shipping_rules_currency_usd", sql`${t.currency} = 'USD'`),
    thresholdNonnegative: check(
      "shipping_rules_threshold_nonnegative",
      sql`${t.freeShippingThresholdMinor} >= 0`
    ),
    versionLength: check(
      "shipping_rules_version_length",
      sql`char_length(${t.version}) BETWEEN 1 AND 64`
    ),
    interval: check(
      "shipping_rules_interval",
      sql`${t.effectiveTo} IS NULL OR ${t.effectiveFrom} < ${t.effectiveTo}`
    )
  })
);

export const taxSettings = pgTable(
  "tax_settings",
  {
    id: uuid("id").primaryKey(),
    mode: lumTaxMode("mode").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    version: text("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    // Exactly one authoritative tax mode per environment at a time (C-04).
    oneEnabled: uniqueIndex("tax_settings_one_enabled")
      .on(t.enabled)
      .where(sql`${t.enabled} = true`),
    versionLength: check(
      "tax_settings_version_length",
      sql`char_length(${t.version}) BETWEEN 1 AND 64`
    )
  })
);

export const taxRateRules = pgTable(
  "tax_rate_rules",
  {
    id: uuid("id").primaryKey(),
    country: text("country").notNull(),
    state: text("state"),
    postalPrefixes: text("postal_prefixes").array(),
    rateBp: integer("rate_bp").notNull(),
    appliesToGoods: boolean("applies_to_goods").notNull().default(true),
    appliesToShipping: boolean("applies_to_shipping").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    version: text("version").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    countryFormat: check("tax_rate_rules_country_format", sql`${t.country} ~ '^[A-Z]{2}$'`),
    stateFormat: check("tax_rate_rules_state_format", sql`${t.state} ~ '^[A-Z]{2}$'`),
    rateBpRange: check("tax_rate_rules_rate_bp_range", sql`${t.rateBp} BETWEEN 0 AND 10000`),
    versionLength: check(
      "tax_rate_rules_version_length",
      sql`char_length(${t.version}) BETWEEN 1 AND 64`
    ),
    interval: check(
      "tax_rate_rules_interval",
      sql`${t.effectiveTo} IS NULL OR ${t.effectiveFrom} < ${t.effectiveTo}`
    )
  })
);

export const pricingConfigVersions = pgTable(
  "pricing_config_versions",
  {
    id: uuid("id").primaryKey(),
    version: text("version").notNull().unique(),
    shippingZoneId: uuid("shipping_zone_id").notNull(),
    shippingZoneVersion: text("shipping_zone_version").notNull(),
    shippingRuleId: uuid("shipping_rule_id").notNull(),
    shippingRuleVersion: text("shipping_rule_version").notNull(),
    taxSettingsId: uuid("tax_settings_id").notNull(),
    taxSettingsVersion: text("tax_settings_version").notNull(),
    taxMode: lumTaxMode("tax_mode").notNull(),
    taxRuleId: uuid("tax_rule_id"),
    taxRuleVersion: text("tax_rule_version"),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    versionLength: check(
      "pricing_config_versions_version_length",
      sql`char_length(${t.version}) BETWEEN 1 AND 64`
    ),
    taxModeMatches: check(
      "pricing_config_tax_mode_matches",
      sql`${t.taxMode} <> 'stripe_tax' OR (${t.taxRuleId} IS NULL AND ${t.taxRuleVersion} IS NULL)`
    )
  })
);

export const exchangeRates = pgTable(
  "exchange_rates",
  {
    id: uuid("id").primaryKey(),
    baseCurrency: text("base_currency").notNull(),
    quoteCurrency: text("quote_currency").notNull(),
    // Mirrors ExchangeRateStringSchema: positive fixed-point decimal, max 8 fraction digits.
    rate: text("rate").notNull(),
    source: text("source").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    version: text("version").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    // exchange_rates_no_overlap (EXCLUDE USING gist) is declared in 0001_initial_schema.sql.
    // Drizzle 0.38 has no EXCLUDE constraint builder; mirror its GIST backing index so the
    // canonical constraint name and exclusivity predicate stay visible in the typed schema.
    noOverlapGist: index("exchange_rates_no_overlap")
      .using(
        "gist",
        t.baseCurrency,
        t.quoteCurrency,
        sql`tstzrange(${t.effectiveFrom}, ${t.effectiveTo}, '[)')`
      )
      .where(sql`${t.enabled}`),
    quoteVersionUnique: uniqueIndex("exchange_rates_quote_version_unique").on(
      t.quoteCurrency,
      t.version
    ),
    baseUsd: check("exchange_rates_base_usd", sql`${t.baseCurrency} = 'USD'`),
    quoteCurrencyAllowed: check(
      "exchange_rates_quote_allowed",
      sql`${t.quoteCurrency} IN ('EUR', 'GBP')`
    ),
    rateFormat: check(
      "exchange_rates_rate_format",
      sql`${t.rate} ~ '^(0\\.0*[1-9][0-9]{0,7}|[1-9][0-9]*(\\.[0-9]{1,8})?)$'`
    ),
    sourceLength: check(
      "exchange_rates_source_length",
      sql`char_length(${t.source}) BETWEEN 1 AND 200`
    ),
    versionLength: check(
      "exchange_rates_version_length",
      sql`char_length(${t.version}) BETWEEN 1 AND 64`
    ),
    interval: check(
      "exchange_rates_interval",
      sql`${t.effectiveTo} IS NULL OR ${t.effectiveFrom} < ${t.effectiveTo}`
    )
  })
);

// ---------------------------------------------------------------------------
// Orders: frozen USD price snapshot + immutable line items + append-only events
// ---------------------------------------------------------------------------

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey(),
    orderNumber: text("order_number").notNull().unique(),
    status: lumOrderStatus("status").notNull().default("pending_payment"),
    email: text("email").notNull(),
    address: jsonb("address").$type<Record<string, unknown>>().notNull(),
    currency: text("currency").notNull(),
    guestTokenHash: text("guest_token_hash"),

    // Frozen OrderPriceSnapshot (OrderPriceSnapshotSchema, snapshotVersion = 1).
    priceSnapshotVersion: integer("price_snapshot_version").notNull().default(1),
    subtotalMinor: integer("subtotal_minor").notNull(),
    discountTotalMinor: integer("discount_total_minor").notNull(),
    shippingTotalMinor: integer("shipping_total_minor").notNull(),
    taxTotalMinor: integer("tax_total_minor").notNull(),
    totalMinor: integer("total_minor").notNull(),
    taxMode: lumTaxMode("tax_mode").notNull(),
    pricingConfigVersion: jsonb("pricing_config_version")
      .$type<Record<string, unknown>>()
      .notNull(),
    shippingZoneId: uuid("shipping_zone_id").notNull(),
    shippingRuleId: uuid("shipping_rule_id").notNull(),
    taxRuleId: uuid("tax_rule_id"),
    taxCalculationRef: text("tax_calculation_ref"),
    priceSnapshotFrozenAt: timestamp("price_snapshot_frozen_at", {
      withTimezone: true
    }).notNull(),

    // PaymentSummary (USD only; cumulative refund never exceeds paid).
    paidAmountMinor: integer("paid_amount_minor").notNull().default(0),
    refundedAmountMinor: integer("refunded_amount_minor").notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    statusExpiresIdx: index("orders_status_expires_idx").on(t.status, t.expiresAt),
    createdAtIdx: index("orders_created_at_idx").on(sql`${t.createdAt} DESC`),
    orderNumberFormat: check(
      "orders_order_number_format",
      sql`${t.orderNumber} ~ '^LM-[0-9]{8}-[0-9]{4}$'`
    ),
    emailLength: check("orders_email_length", sql`char_length(${t.email}) BETWEEN 3 AND 254`),
    addressObject: check("orders_address_object", sql`jsonb_typeof(${t.address}) = 'object'`),
    usdOnly: check("orders_currency_usd", sql`${t.currency} = 'USD'`),
    guestTokenHashLength: check(
      "orders_guest_token_hash_length",
      sql`char_length(${t.guestTokenHash}) BETWEEN 1 AND 128`
    ),
    snapshotVersion: check("orders_snapshot_version", sql`${t.priceSnapshotVersion} = 1`),
    subtotalMinorNonnegative: check(
      "orders_subtotal_minor_nonnegative",
      sql`${t.subtotalMinor} >= 0`
    ),
    discountTotalMinorNonnegative: check(
      "orders_discount_total_minor_nonnegative",
      sql`${t.discountTotalMinor} >= 0`
    ),
    shippingTotalMinorNonnegative: check(
      "orders_shipping_total_minor_nonnegative",
      sql`${t.shippingTotalMinor} >= 0`
    ),
    taxTotalMinorNonnegative: check(
      "orders_tax_total_minor_nonnegative",
      sql`${t.taxTotalMinor} >= 0`
    ),
    totalMinorNonnegative: check("orders_total_minor_nonnegative", sql`${t.totalMinor} >= 0`),
    pricingConfigVersionObject: check(
      "orders_pricing_config_version_object",
      sql`jsonb_typeof(${t.pricingConfigVersion}) = 'object'`
    ),
    taxCalculationRefLength: check(
      "orders_tax_calculation_ref_length",
      sql`char_length(${t.taxCalculationRef}) BETWEEN 1 AND 200`
    ),
    paidAmountNonnegative: check("orders_paid_amount_nonnegative", sql`${t.paidAmountMinor} >= 0`),
    refundedAmountNonnegative: check(
      "orders_refunded_amount_nonnegative",
      sql`${t.refundedAmountMinor} >= 0`
    ),
    snapshotFormula: check(
      "orders_snapshot_formula",
      sql`${t.subtotalMinor} + ${t.shippingTotalMinor} + ${t.taxTotalMinor} - ${t.discountTotalMinor} = ${t.totalMinor}
          AND ${t.totalMinor} >= 0
          AND ${t.discountTotalMinor} <= ${t.subtotalMinor} + ${t.shippingTotalMinor} + ${t.taxTotalMinor}`
    ),
    snapshotTaxMode: check(
      "orders_snapshot_tax_mode",
      sql`${t.taxMode}::text = ${t.pricingConfigVersion}->>'taxMode'
          AND ((${t.taxMode} = 'stripe_tax' AND ${t.taxCalculationRef} IS NOT NULL)
               OR (${t.taxMode} = 'manual' AND ${t.taxCalculationRef} IS NULL))`
    ),
    refundWithinPaid: check(
      "orders_refund_within_paid",
      sql`${t.refundedAmountMinor} <= ${t.paidAmountMinor}`
    )
  })
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    variantId: uuid("variant_id").notNull(),
    productId: uuid("product_id").notNull(),
    sku: text("sku").notNull(),
    title: text("title").notNull(),
    options: jsonb("options").$type<Record<string, string>>().notNull().default({}),
    unitPriceMinor: integer("unit_price_minor").notNull(),
    currency: text("currency").notNull(),
    quantity: integer("quantity").notNull(),
    lineSubtotalMinor: integer("line_subtotal_minor").notNull(),
    discountAllocatedMinor: integer("discount_allocated_minor").notNull().default(0)
  },
  (t) => ({
    orderIdx: index("order_items_order_idx").on(t.orderId),
    skuLength: check("order_items_sku_length", sql`char_length(${t.sku}) BETWEEN 1 AND 64`),
    titleLength: check("order_items_title_length", sql`char_length(${t.title}) BETWEEN 1 AND 200`),
    optionsObject: check("order_items_options_object", sql`jsonb_typeof(${t.options}) = 'object'`),
    unitPriceNonnegative: check(
      "order_items_unit_price_nonnegative",
      sql`${t.unitPriceMinor} >= 0`
    ),
    usdOnly: check("order_items_currency_usd", sql`${t.currency} = 'USD'`),
    quantityRange: check("order_items_quantity_range", sql`${t.quantity} BETWEEN 1 AND 99`),
    lineSubtotalNonnegative: check(
      "order_items_line_subtotal_nonnegative",
      sql`${t.lineSubtotalMinor} >= 0`
    ),
    discountAllocatedNonnegative: check(
      "order_items_discount_allocated_nonnegative",
      sql`${t.discountAllocatedMinor} >= 0`
    )
  })
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    type: lumOrderEventType("type").notNull(),
    fromStatus: lumOrderStatus("from_status"),
    toStatus: lumOrderStatus("to_status"),
    actor: text("actor").notNull(),
    requestId: text("request_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    orderTimeIdx: index("order_events_order_time_idx").on(t.orderId, t.createdAt),
    actorLength: check("order_events_actor_length", sql`char_length(${t.actor}) BETWEEN 1 AND 100`),
    requestIdLength: check(
      "order_events_request_id_length",
      sql`char_length(${t.requestId}) BETWEEN 1 AND 128`
    )
  })
);

export const orderNotes = pgTable(
  "order_notes",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    note: text("note").notNull(),
    operatorId: uuid("operator_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    noteLength: check("order_notes_note_length", sql`char_length(${t.note}) BETWEEN 1 AND 1000`)
  })
);

export const shipments = pgTable(
  "shipments",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .unique()
      .references(() => orders.id),
    carrier: text("carrier").notNull(),
    trackingNumber: text("tracking_number").notNull(),
    shippedAt: timestamp("shipped_at", { withTimezone: true }).notNull().defaultNow(),
    operatorId: uuid("operator_id")
  },
  (t) => ({
    carrierLength: check(
      "shipments_carrier_length",
      sql`char_length(${t.carrier}) BETWEEN 1 AND 100`
    ),
    trackingNumberLength: check(
      "shipments_tracking_number_length",
      sql`char_length(${t.trackingNumber}) BETWEEN 1 AND 100`
    )
  })
);

// ---------------------------------------------------------------------------
// Payments, attempts, webhook events (two-layer dedupe), refunds, reconciliation
// ---------------------------------------------------------------------------

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    provider: lumPaymentProvider("provider").notNull(),
    providerPaymentId: text("provider_payment_id").notNull(),
    providerCheckoutSessionId: text("provider_checkout_session_id"),
    providerChargeId: text("provider_charge_id"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    status: lumPaymentStatus("status").notNull().default("pending"),
    refundedAmountMinor: integer("refunded_amount_minor").notNull().default(0),
    failureReasonSafeSummary: text("failure_reason_safe_summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    providerFactUnique: unique("payments_provider_fact_unique").on(t.provider, t.providerPaymentId),
    // Layer-2 dedupe: at most one successful payment fact per order.
    oneSuccessfulPerOrder: uniqueIndex("payments_one_successful_per_order")
      .on(t.orderId)
      .where(sql`${t.status} IN ('paid', 'partially_refunded', 'refunded')`),
    providerPaymentIdLength: check(
      "payments_provider_payment_id_length",
      sql`char_length(${t.providerPaymentId}) BETWEEN 1 AND 64`
    ),
    checkoutSessionIdLength: check(
      "payments_checkout_session_id_length",
      sql`char_length(${t.providerCheckoutSessionId}) BETWEEN 1 AND 64`
    ),
    chargeIdLength: check(
      "payments_charge_id_length",
      sql`char_length(${t.providerChargeId}) BETWEEN 1 AND 64`
    ),
    amountNonnegative: check("payments_amount_nonnegative", sql`${t.amountMinor} >= 0`),
    usdOnly: check("payments_currency_usd", sql`${t.currency} = 'USD'`),
    refundedAmountNonnegative: check(
      "payments_refunded_amount_nonnegative",
      sql`${t.refundedAmountMinor} >= 0`
    ),
    failureReasonLength: check(
      "payments_failure_reason_length",
      sql`char_length(${t.failureReasonSafeSummary}) <= 300`
    ),
    refundWithinAmount: check(
      "payments_refund_within_amount",
      sql`${t.refundedAmountMinor} <= ${t.amountMinor}`
    )
  })
);

export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    provider: lumPaymentProvider("provider").notNull(),
    providerPaymentId: text("provider_payment_id"),
    status: lumPaymentAttemptStatus("status").notNull(),
    failureReasonSafeSummary: text("failure_reason_safe_summary"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    providerPaymentIdLength: check(
      "payment_attempts_provider_payment_id_length",
      sql`char_length(${t.providerPaymentId}) BETWEEN 1 AND 64`
    ),
    failureReasonLength: check(
      "payment_attempts_failure_reason_length",
      sql`char_length(${t.failureReasonSafeSummary}) <= 300`
    )
  })
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey(),
    provider: lumPaymentProvider("provider").notNull(),
    eventId: text("event_id").notNull(),
    type: lumWebhookEventType("type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    processingStatus: lumWebhookProcessingStatus("processing_status").notNull().default("received"),
    attemptCount: integer("attempt_count").notNull().default(0),
    payloadDigest: char("payload_digest", { length: 64 }).notNull(),
    errorSafeSummary: text("error_safe_summary")
  },
  (t) => ({
    // Layer-1 dedupe: composite unique, never event_id alone.
    providerEventUnique: unique("webhook_events_provider_event_unique").on(t.provider, t.eventId),
    statusIdx: index("webhook_events_status_idx").on(t.processingStatus, t.receivedAt),
    eventIdLength: check(
      "webhook_events_event_id_length",
      sql`char_length(${t.eventId}) BETWEEN 1 AND 64`
    ),
    attemptCountNonnegative: check(
      "webhook_events_attempt_count_nonnegative",
      sql`${t.attemptCount} >= 0`
    ),
    payloadDigestFormat: check(
      "webhook_events_payload_digest_format",
      sql`${t.payloadDigest} ~ '^[0-9a-f]{64}$'`
    ),
    errorSafeSummaryLength: check(
      "webhook_events_error_safe_summary_length",
      sql`char_length(${t.errorSafeSummary}) <= 300`
    )
  })
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id),
    provider: lumPaymentProvider("provider").notNull(),
    providerRefundId: text("provider_refund_id").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    status: lumRefundStatus("status").notNull().default("pending"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    providerRefundUnique: unique("refunds_provider_refund_unique").on(
      t.provider,
      t.providerRefundId
    ),
    providerRefundIdLength: check(
      "refunds_provider_refund_id_length",
      sql`char_length(${t.providerRefundId}) BETWEEN 1 AND 64`
    ),
    amountNonnegative: check("refunds_amount_nonnegative", sql`${t.amountMinor} >= 0`),
    usdOnly: check("refunds_currency_usd", sql`${t.currency} = 'USD'`),
    reasonLength: check("refunds_reason_length", sql`char_length(${t.reason}) <= 300`)
  })
);

export const paymentReconciliationCases = pgTable(
  "payment_reconciliation_cases",
  {
    id: uuid("id").primaryKey(),
    orderId: uuid("order_id").references(() => orders.id),
    provider: lumPaymentProvider("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    providerPaymentId: text("provider_payment_id"),
    providerRefundId: text("provider_refund_id"),
    mismatchType: lumMismatchType("mismatch_type").notNull(),
    expectedSnapshotSummary: jsonb("expected_snapshot_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    actualExternalFacts: jsonb("actual_external_facts")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: lumReconciliationStatus("status").notNull().default("open"),
    resolutionSummary: text("resolution_summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true })
  },
  (t) => ({
    statusIdx: index("reconciliation_cases_status_idx").on(t.status, sql`${t.createdAt} DESC`),
    providerEventIdLength: check(
      "reconciliation_cases_provider_event_id_length",
      sql`char_length(${t.providerEventId}) BETWEEN 1 AND 64`
    ),
    providerPaymentIdLength: check(
      "reconciliation_cases_provider_payment_id_length",
      sql`char_length(${t.providerPaymentId}) BETWEEN 1 AND 64`
    ),
    providerRefundIdLength: check(
      "reconciliation_cases_provider_refund_id_length",
      sql`char_length(${t.providerRefundId}) BETWEEN 1 AND 64`
    ),
    expectedSnapshotObject: check(
      "reconciliation_cases_expected_snapshot_object",
      sql`jsonb_typeof(${t.expectedSnapshotSummary}) = 'object'`
    ),
    actualExternalObject: check(
      "reconciliation_cases_actual_external_object",
      sql`jsonb_typeof(${t.actualExternalFacts}) = 'object'`
    ),
    resolutionSummaryLength: check(
      "reconciliation_cases_resolution_summary_length",
      sql`char_length(${t.resolutionSummary}) <= 1000`
    )
  })
);

// ---------------------------------------------------------------------------
// Admin identity (C-07), audit & outbox
// ---------------------------------------------------------------------------

export const adminUsers = pgTable(
  "admin_users",
  {
    id: uuid("id").primaryKey(),
    login: text("login").notNull().unique(),
    // C-07: Argon2id adaptive hash only; no plaintext or reversible credentials.
    passwordHash: text("password_hash").notNull(),
    role: lumAdminRole("role").notNull().default("read_only"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    loginFormat: check(
      "admin_users_login_format",
      sql`${t.login} = lower(${t.login}) AND char_length(${t.login}) BETWEEN 3 AND 254`
    ),
    passwordHashLength: check(
      "admin_users_password_hash_length",
      sql`char_length(${t.passwordHash}) BETWEEN 1 AND 300`
    ),
    argon2idHash: check(
      "admin_users_argon2id_hash",
      sql`${t.passwordHash} ~ '^\\$argon2id\\$v=19\\$m=[0-9]+,t=[0-9]+,p=[0-9]+\\$[A-Za-z0-9+/_-]+\\$[A-Za-z0-9+/_-]+$'`
    )
  })
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey(),
    actorId: uuid("actor_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    beforeSafeSummary: jsonb("before_safe_summary").$type<Record<string, unknown> | null>(),
    afterSafeSummary: jsonb("after_safe_summary").$type<Record<string, unknown> | null>(),
    requestId: text("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    entityIdx: index("audit_logs_entity_idx").on(
      t.entityType,
      t.entityId,
      sql`${t.createdAt} DESC`
    ),
    actionLength: check(
      "audit_logs_action_length",
      sql`char_length(${t.action}) BETWEEN 1 AND 120`
    ),
    entityTypeLength: check(
      "audit_logs_entity_type_length",
      sql`char_length(${t.entityType}) BETWEEN 1 AND 120`
    ),
    beforeSafeSummaryObject: check(
      "audit_logs_before_safe_summary_object",
      sql`${t.beforeSafeSummary} IS NULL OR jsonb_typeof(${t.beforeSafeSummary}) = 'object'`
    ),
    afterSafeSummaryObject: check(
      "audit_logs_after_safe_summary_object",
      sql`${t.afterSafeSummary} IS NULL OR jsonb_typeof(${t.afterSafeSummary}) = 'object'`
    ),
    requestIdLength: check(
      "audit_logs_request_id_length",
      sql`char_length(${t.requestId}) BETWEEN 1 AND 128`
    )
  })
);

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid("id").primaryKey(),
    template: lumEmailTemplate("template").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    recipient: text("recipient").notNull(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    status: lumEmailOutboxStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    providerMessageId: text("provider_message_id"),
    lastErrorSafeSummary: text("last_error_safe_summary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true })
  },
  (t) => ({
    pendingIdx: index("email_outbox_pending_idx")
      .on(t.status, t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    recipientLength: check(
      "email_outbox_recipient_length",
      sql`char_length(${t.recipient}) <= 254`
    ),
    dedupeKeyLength: check(
      "email_outbox_dedupe_key_length",
      sql`char_length(${t.dedupeKey}) BETWEEN 1 AND 200`
    ),
    attemptsNonnegative: check("email_outbox_attempts_nonnegative", sql`${t.attempts} >= 0`),
    providerMessageIdLength: check(
      "email_outbox_provider_message_id_length",
      sql`char_length(${t.providerMessageId}) <= 200`
    ),
    lastErrorSafeSummaryLength: check(
      "email_outbox_last_error_safe_summary_length",
      sql`char_length(${t.lastErrorSafeSummary}) <= 300`
    )
  })
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").primaryKey(),
    scopeType: lumIdempotencyScopeType("scope_type").notNull(),
    scopeId: text("scope_id").notNull(),
    method: lumIdempotencyMethod("method").notNull(),
    normalizedRoute: text("normalized_route").notNull(),
    key: text("key").notNull(),
    requestHash: char("request_hash", { length: 64 }).notNull(),
    status: lumIdempotencyStatus("status").notNull().default("processing"),
    responseStatus: integer("response_status"),
    responseBodySafeSnapshot: text("response_body_safe_snapshot"),
    resourceId: uuid("resource_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => ({
    scopeKeyUnique: unique("idempotency_scope_key_unique").on(
      t.scopeType,
      t.scopeId,
      t.method,
      t.normalizedRoute,
      t.key
    ),
    resultConsistency: check(
      "idempotency_result_consistency",
      sql`(${t.status} <> 'succeeded') OR (${t.responseStatus} IS NOT NULL AND ${t.resourceId} IS NOT NULL)`
    ),
    expiryIdx: index("idempotency_keys_expiry_idx").on(t.expiresAt),
    scopeIdLength: check(
      "idempotency_keys_scope_id_length",
      sql`char_length(${t.scopeId}) BETWEEN 1 AND 128`
    ),
    normalizedRouteLength: check(
      "idempotency_keys_normalized_route_length",
      sql`char_length(${t.normalizedRoute}) BETWEEN 1 AND 300`
    ),
    keyFormat: check("idempotency_keys_key_format", sql`${t.key} ~ '^[A-Za-z0-9_-]{16,128}$'`),
    requestHashFormat: check(
      "idempotency_keys_request_hash_format",
      sql`${t.requestHash} ~ '^[0-9a-f]{64}$'`
    ),
    responseStatusRange: check(
      "idempotency_keys_response_status_range",
      sql`${t.responseStatus} BETWEEN 100 AND 599`
    ),
    responseBodySafeSnapshotLength: check(
      "idempotency_keys_response_body_safe_snapshot_length",
      sql`char_length(${t.responseBodySafeSnapshot}) <= 10000`
    )
  })
);
