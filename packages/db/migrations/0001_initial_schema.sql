-- Lumora T103 initial PostgreSQL 16 schema.
-- Bound to frozen contract @lumora/core@0.1.0-contract-v1 (C-13 / T005).
-- Invariants: USD-only settlement money, immutable order price snapshots, versioned
-- pricing/FX config, two-layer webhook idempotency, transactional outbox, audit append-only.
-- Execution: pnpm db:migrate (local/test environments only; no production migration policy).

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Enumerations (values mirror @lumora/core/contracts zod enums exactly)
-- ---------------------------------------------------------------------------

CREATE TYPE lum_product_status AS ENUM ('draft', 'active', 'archived');
CREATE TYPE lum_coupon_type AS ENUM ('fixed', 'percentage', 'free_shipping');
CREATE TYPE lum_coupon_redemption_status AS ENUM ('reserved', 'committed', 'released');
CREATE TYPE lum_inventory_reservation_status AS ENUM ('reserved', 'committed', 'released');
CREATE TYPE lum_inventory_movement_reason AS ENUM (
  'reserve', 'commit', 'release', 'admin_adjust', 'seed', 'reconcile'
);
CREATE TYPE lum_order_status AS ENUM (
  'pending_payment', 'paid', 'shipped', 'cancelled', 'refunded'
);
CREATE TYPE lum_order_event_type AS ENUM (
  'created', 'paid', 'payment_failed', 'cancelled', 'shipped',
  'refund_partial', 'refunded', 'reconciliation_opened'
);
CREATE TYPE lum_tax_mode AS ENUM ('manual', 'stripe_tax');
CREATE TYPE lum_payment_provider AS ENUM ('stripe', 'paypal');
CREATE TYPE lum_payment_status AS ENUM (
  'pending', 'paid', 'failed', 'partially_refunded', 'refunded'
);
CREATE TYPE lum_payment_attempt_status AS ENUM ('pending', 'succeeded', 'failed');
CREATE TYPE lum_webhook_event_type AS ENUM (
  'checkout.session.completed',
  'payment_intent.payment_failed',
  'checkout.session.expired',
  'charge.refunded',
  'payment_intent.succeeded',
  'unknown'
);
CREATE TYPE lum_webhook_processing_status AS ENUM (
  'received', 'processing', 'processed', 'failed', 'ignored', 'duplicate_noop'
);
CREATE TYPE lum_refund_status AS ENUM ('pending', 'succeeded', 'failed', 'canceled');
CREATE TYPE lum_mismatch_type AS ENUM (
  'amount_mismatch', 'currency_mismatch', 'order_mismatch', 'late_payment',
  'duplicate_payment', 'unmatched', 'refund_exceeds_paid'
);
CREATE TYPE lum_reconciliation_status AS ENUM ('open', 'reviewing', 'resolved');
CREATE TYPE lum_admin_role AS ENUM ('read_only', 'operator', 'admin');
CREATE TYPE lum_email_template AS ENUM ('order_confirmation', 'shipped', 'refund');
CREATE TYPE lum_email_outbox_status AS ENUM ('pending', 'sent', 'failed', 'canceled');
CREATE TYPE lum_idempotency_scope_type AS ENUM ('cart', 'checkout', 'admin');
CREATE TYPE lum_idempotency_method AS ENUM ('POST', 'PATCH', 'PUT', 'DELETE');
CREATE TYPE lum_idempotency_status AS ENUM ('processing', 'succeeded', 'failed');

-- ---------------------------------------------------------------------------
-- Shared triggers: updated_at maintenance and immutability guards
-- ---------------------------------------------------------------------------

CREATE FUNCTION lum_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Whitelist guard: every column except enabled / effective_to is immutable in place.
-- Using to_jsonb keeps the guard exhaustive even if business columns are added later.
CREATE FUNCTION lum_block_versioned_config_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  col text;
  old_row jsonb;
  new_row jsonb;
  mutable_columns text[] := ARRAY['enabled', 'effective_to'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Versioned configuration rows cannot be physically deleted; disable or create a new version';
  END IF;
  old_row := to_jsonb(OLD);
  new_row := to_jsonb(NEW);
  FOR col IN SELECT jsonb_object_keys(old_row) LOOP
    IF NOT (col = ANY(mutable_columns))
       AND (new_row -> col) IS DISTINCT FROM (old_row -> col) THEN
      RAISE EXCEPTION 'Versioned configuration column %.% is immutable; insert a new version', TG_TABLE_NAME, col;
    END IF;
  END LOOP;
  IF (new_row ->> 'enabled') IS DISTINCT FROM (old_row ->> 'enabled')
     AND NOT ((old_row ->> 'enabled') = 'true' AND (new_row ->> 'enabled') = 'false') THEN
    RAISE EXCEPTION 'Versioned configuration may only be disabled (true -> false)';
  END IF;
  IF (new_row -> 'effective_to') IS DISTINCT FROM (old_row -> 'effective_to') THEN
    IF jsonb_typeof(old_row -> 'effective_to') <> 'null'
       OR jsonb_typeof(new_row -> 'effective_to') = 'null'
       OR NOT (NEW.effective_from < (new_row ->> 'effective_to')::timestamptz) THEN
      RAISE EXCEPTION 'effective_to may only be set once and must be later than effective_from';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION lum_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are append-only / immutable', TG_TABLE_NAME;
END;
$$;

CREATE FUNCTION lum_block_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable facts and cannot be deleted', TG_TABLE_NAME;
END;
$$;

CREATE FUNCTION lum_validate_shipping_zone_countries() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  code text;
BEGIN
  IF NEW.countries IS NULL OR cardinality(NEW.countries) < 1 THEN
    RAISE EXCEPTION 'shipping_zones.countries must contain at least one ISO-3166 alpha-2 code';
  END IF;
  FOREACH code IN ARRAY NEW.countries LOOP
    IF code IS NULL OR code !~ '^[A-Z]{2}$' THEN
      RAISE EXCEPTION 'shipping_zones.countries must contain ISO-3166 alpha-2 codes';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE FUNCTION lum_block_order_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'pending_payment' AND NEW.status IN ('paid', 'cancelled'))
       OR (OLD.status = 'paid' AND NEW.status IN ('shipped', 'refunded'))
       OR (OLD.status = 'shipped' AND NEW.status = 'refunded')
     ) THEN
    RAISE EXCEPTION 'Illegal order status transition: % -> %', OLD.status, NEW.status;
  END IF;
  IF NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.address IS DISTINCT FROM OLD.address
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.guest_token_hash IS DISTINCT FROM OLD.guest_token_hash
     OR NEW.price_snapshot_version IS DISTINCT FROM OLD.price_snapshot_version
     OR NEW.subtotal_minor IS DISTINCT FROM OLD.subtotal_minor
     OR NEW.discount_total_minor IS DISTINCT FROM OLD.discount_total_minor
     OR NEW.shipping_total_minor IS DISTINCT FROM OLD.shipping_total_minor
     OR NEW.tax_total_minor IS DISTINCT FROM OLD.tax_total_minor
     OR NEW.total_minor IS DISTINCT FROM OLD.total_minor
     OR NEW.tax_mode IS DISTINCT FROM OLD.tax_mode
     OR NEW.pricing_config_version IS DISTINCT FROM OLD.pricing_config_version
     OR NEW.shipping_zone_id IS DISTINCT FROM OLD.shipping_zone_id
     OR NEW.shipping_rule_id IS DISTINCT FROM OLD.shipping_rule_id
     OR NEW.tax_rule_id IS DISTINCT FROM OLD.tax_rule_id
     OR NEW.tax_calculation_ref IS DISTINCT FROM OLD.tax_calculation_ref
     OR NEW.price_snapshot_frozen_at IS DISTINCT FROM OLD.price_snapshot_frozen_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'Frozen order snapshot and confirmed order state cannot be rewritten';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION lum_block_payment_fact_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.provider_payment_id IS DISTINCT FROM OLD.provider_payment_id
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Confirmed payment fact fields cannot be rewritten';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION lum_block_refund_fact_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.provider_refund_id IS DISTINCT FROM OLD.provider_refund_id
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Recorded refund fact fields cannot be rewritten';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Catalog: categories, products, variants, images
-- ---------------------------------------------------------------------------

CREATE TABLE categories (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text CHECK (char_length(description) <= 2000),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 10000),
  category_id uuid NOT NULL REFERENCES categories (id),
  status lum_product_status NOT NULL DEFAULT 'draft',
  seo_title text CHECK (char_length(seo_title) <= 200),
  seo_description text CHECK (char_length(seo_description) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_category_status_idx ON products (category_id, status);

CREATE TABLE product_images (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products (id),
  r2_key text NOT NULL CHECK (char_length(r2_key) BETWEEN 1 AND 512),
  url text NOT NULL CHECK (char_length(url) <= 1024),
  alt text NOT NULL DEFAULT '' CHECK (char_length(alt) <= 300),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0)
);
CREATE INDEX product_images_product_sort_idx ON product_images (product_id, sort_order);

CREATE TABLE product_variants (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products (id),
  sku text NOT NULL UNIQUE CHECK (char_length(sku) BETWEEN 1 AND 64),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  options jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(options) = 'object'),
  price_minor integer NOT NULL CHECK (price_minor >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_variants_product_active_idx ON product_variants (product_id, active);

-- ---------------------------------------------------------------------------
-- Inventory: on_hand / reserved / movements / reservations
-- ---------------------------------------------------------------------------

CREATE TABLE inventory_items (
  variant_id uuid PRIMARY KEY REFERENCES product_variants (id),
  sku text NOT NULL UNIQUE CHECK (char_length(sku) BETWEEN 1 AND 64),
  on_hand integer NOT NULL CHECK (on_hand >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  low_stock_threshold integer NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_available_nonnegative CHECK (on_hand >= reserved)
);

CREATE TABLE inventory_reservations (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL,
  variant_id uuid NOT NULL REFERENCES product_variants (id),
  quantity integer NOT NULL CHECK (quantity > 0),
  status lum_inventory_reservation_status NOT NULL DEFAULT 'reserved',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inventory_reservations_active_unique
  ON inventory_reservations (order_id, variant_id) WHERE status = 'reserved';
CREATE INDEX inventory_reservations_expiry_idx
  ON inventory_reservations (expires_at) WHERE status = 'reserved';

CREATE TABLE inventory_movements (
  id uuid PRIMARY KEY,
  variant_id uuid NOT NULL REFERENCES product_variants (id),
  delta_on_hand integer NOT NULL,
  delta_reserved integer NOT NULL,
  reason lum_inventory_movement_reason NOT NULL,
  order_id uuid,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_variant_idx ON inventory_movements (variant_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Carts and coupons
-- ---------------------------------------------------------------------------

CREATE TABLE carts (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) BETWEEN 1 AND 128),
  coupon_code text CHECK (char_length(coupon_code) BETWEEN 3 AND 40),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
  cart_id uuid NOT NULL REFERENCES carts (id),
  variant_id uuid NOT NULL REFERENCES product_variants (id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cart_id, variant_id)
);

CREATE TABLE coupons (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,40}$'),
  type lum_coupon_type NOT NULL,
  amount_minor integer CHECK (amount_minor >= 0),
  discount_bp integer CHECK (discount_bp BETWEEN 0 AND 10000),
  min_subtotal_minor integer NOT NULL DEFAULT 0 CHECK (min_subtotal_minor >= 0),
  max_discount_minor integer CHECK (max_discount_minor >= 0),
  applies_to_categories jsonb CHECK (applies_to_categories IS NULL OR jsonb_typeof(applies_to_categories) = 'array'),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  usage_limit integer CHECK (usage_limit IS NULL OR usage_limit > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  reserved_count integer NOT NULL DEFAULT 0 CHECK (reserved_count >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coupons_interval CHECK (starts_at < ends_at),
  CONSTRAINT coupons_quota CHECK (usage_limit IS NULL OR used_count + reserved_count <= usage_limit),
  CONSTRAINT coupons_rule_shape CHECK (
    (type = 'fixed' AND amount_minor IS NOT NULL AND discount_bp IS NULL)
    OR (type = 'percentage' AND discount_bp IS NOT NULL AND amount_minor IS NULL)
    OR (type = 'free_shipping' AND amount_minor IS NULL AND discount_bp IS NULL)
  )
);

CREATE TABLE coupon_redemptions (
  id uuid PRIMARY KEY,
  coupon_code text NOT NULL,
  cart_id uuid REFERENCES carts (id),
  order_id uuid,
  discount_minor integer NOT NULL CHECK (discount_minor >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  status lum_coupon_redemption_status NOT NULL DEFAULT 'reserved',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- C-06: one coupon per order, no stacking.
CREATE UNIQUE INDEX coupon_redemptions_active_order_unique
  ON coupon_redemptions (order_id)
  WHERE status IN ('reserved', 'committed') AND order_id IS NOT NULL;
CREATE UNIQUE INDEX coupon_redemptions_active_cart_unique
  ON coupon_redemptions (cart_id)
  WHERE status = 'reserved' AND cart_id IS NOT NULL;
CREATE INDEX coupon_redemptions_expiry_idx
  ON coupon_redemptions (expires_at) WHERE status = 'reserved';

-- ---------------------------------------------------------------------------
-- Versioned pricing, shipping & tax configuration (C-04) + display-only FX (C-08)
-- ---------------------------------------------------------------------------

CREATE TABLE shipping_zones (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  countries text[] NOT NULL CHECK (array_length(countries, 1) >= 1),
  subdivisions text[],
  postal_prefixes text[],
  priority integer NOT NULL DEFAULT 0 CHECK (priority >= 0),
  enabled boolean NOT NULL DEFAULT true,
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 64),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipping_zones_interval CHECK (effective_to IS NULL OR effective_from < effective_to)
);
CREATE TRIGGER shipping_zones_countries_iso BEFORE INSERT OR UPDATE ON shipping_zones
  FOR EACH ROW EXECUTE FUNCTION lum_validate_shipping_zone_countries();

CREATE TABLE shipping_rules (
  id uuid PRIMARY KEY,
  zone_id uuid NOT NULL REFERENCES shipping_zones (id),
  code text NOT NULL CHECK (char_length(code) BETWEEN 1 AND 64),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  fixed_rate_minor integer NOT NULL CHECK (fixed_rate_minor >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  free_shipping_threshold_minor integer CHECK (free_shipping_threshold_minor >= 0),
  enabled boolean NOT NULL DEFAULT true,
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 64),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipping_rules_interval CHECK (effective_to IS NULL OR effective_from < effective_to)
);
CREATE UNIQUE INDEX shipping_rules_zone_code_version_unique
  ON shipping_rules (zone_id, code, version);

CREATE TABLE tax_settings (
  id uuid PRIMARY KEY,
  mode lum_tax_mode NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 64),
  effective_from timestamptz NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Exactly one authoritative tax mode per environment at a time (C-04: no double taxation).
CREATE UNIQUE INDEX tax_settings_one_enabled ON tax_settings (enabled) WHERE enabled = true;

CREATE TABLE tax_rate_rules (
  id uuid PRIMARY KEY,
  country text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  state text CHECK (state ~ '^[A-Z]{2}$'),
  postal_prefixes text[],
  rate_bp integer NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  applies_to_goods boolean NOT NULL DEFAULT true,
  applies_to_shipping boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 64),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tax_rate_rules_interval CHECK (effective_to IS NULL OR effective_from < effective_to)
);

CREATE TABLE pricing_config_versions (
  id uuid PRIMARY KEY,
  version text NOT NULL UNIQUE CHECK (char_length(version) BETWEEN 1 AND 64),
  shipping_zone_id uuid NOT NULL,
  shipping_zone_version text NOT NULL,
  shipping_rule_id uuid NOT NULL,
  shipping_rule_version text NOT NULL,
  tax_settings_id uuid NOT NULL,
  tax_settings_version text NOT NULL,
  tax_mode lum_tax_mode NOT NULL,
  tax_rule_id uuid,
  tax_rule_version text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pricing_config_tax_mode_matches CHECK (
    tax_mode <> 'stripe_tax' OR (tax_rule_id IS NULL AND tax_rule_version IS NULL)
  )
);

CREATE TABLE exchange_rates (
  id uuid PRIMARY KEY,
  base_currency text NOT NULL CHECK (base_currency = 'USD'),
  quote_currency text NOT NULL CHECK (quote_currency IN ('EUR', 'GBP')),
  -- Mirrors ExchangeRateStringSchema: positive fixed-point decimal, max 8 fraction digits.
  rate text NOT NULL CHECK (
    rate ~ '^(0\.0*[1-9][0-9]{0,7}|[1-9][0-9]*(\.[0-9]{1,8})?)$'
  ),
  source text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 200),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 64),
  enabled boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exchange_rates_interval CHECK (effective_to IS NULL OR effective_from < effective_to),
  -- At most one active display-only rate per (USD, quoteCurrency) at any instant.
  CONSTRAINT exchange_rates_no_overlap EXCLUDE USING gist (
    base_currency WITH =,
    quote_currency WITH =,
    tstzrange(effective_from, effective_to, '[)') WITH &&
  ) WHERE (enabled)
);
CREATE UNIQUE INDEX exchange_rates_quote_version_unique
  ON exchange_rates (quote_currency, version);

CREATE TRIGGER shipping_zones_immutable BEFORE UPDATE OR DELETE ON shipping_zones
  FOR EACH ROW EXECUTE FUNCTION lum_block_versioned_config_mutation();
CREATE TRIGGER shipping_rules_immutable BEFORE UPDATE OR DELETE ON shipping_rules
  FOR EACH ROW EXECUTE FUNCTION lum_block_versioned_config_mutation();
CREATE TRIGGER tax_settings_immutable BEFORE UPDATE OR DELETE ON tax_settings
  FOR EACH ROW EXECUTE FUNCTION lum_block_versioned_config_mutation();
CREATE TRIGGER tax_rate_rules_immutable BEFORE UPDATE OR DELETE ON tax_rate_rules
  FOR EACH ROW EXECUTE FUNCTION lum_block_versioned_config_mutation();
CREATE TRIGGER exchange_rates_immutable BEFORE UPDATE OR DELETE ON exchange_rates
  FOR EACH ROW EXECUTE FUNCTION lum_block_versioned_config_mutation();
CREATE TRIGGER pricing_config_versions_immutable BEFORE UPDATE OR DELETE ON pricing_config_versions
  FOR EACH ROW EXECUTE FUNCTION lum_block_mutation();

-- ---------------------------------------------------------------------------
-- Orders: frozen USD price snapshot + immutable line items + append-only events
-- ---------------------------------------------------------------------------

CREATE TABLE orders (
  id uuid PRIMARY KEY,
  order_number text NOT NULL UNIQUE CHECK (order_number ~ '^LM-[0-9]{8}-[0-9]{4}$'),
  status lum_order_status NOT NULL DEFAULT 'pending_payment',
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  address jsonb NOT NULL CHECK (jsonb_typeof(address) = 'object'),
  currency text NOT NULL CHECK (currency = 'USD'),
  guest_token_hash text CHECK (char_length(guest_token_hash) BETWEEN 1 AND 128),

  -- Frozen OrderPriceSnapshot (mirrors @lumora/core/contracts OrderPriceSnapshotSchema).
  price_snapshot_version integer NOT NULL DEFAULT 1 CHECK (price_snapshot_version = 1),
  subtotal_minor integer NOT NULL CHECK (subtotal_minor >= 0),
  discount_total_minor integer NOT NULL CHECK (discount_total_minor >= 0),
  shipping_total_minor integer NOT NULL CHECK (shipping_total_minor >= 0),
  tax_total_minor integer NOT NULL CHECK (tax_total_minor >= 0),
  total_minor integer NOT NULL CHECK (total_minor >= 0),
  tax_mode lum_tax_mode NOT NULL,
  pricing_config_version jsonb NOT NULL CHECK (jsonb_typeof(pricing_config_version) = 'object'),
  shipping_zone_id uuid NOT NULL,
  shipping_rule_id uuid NOT NULL,
  tax_rule_id uuid,
  tax_calculation_ref text CHECK (char_length(tax_calculation_ref) BETWEEN 1 AND 200),
  price_snapshot_frozen_at timestamptz NOT NULL,

  -- PaymentSummary (USD only; cumulative refund never exceeds paid).
  paid_amount_minor integer NOT NULL DEFAULT 0 CHECK (paid_amount_minor >= 0),
  refunded_amount_minor integer NOT NULL DEFAULT 0 CHECK (refunded_amount_minor >= 0),

  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  shipped_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT orders_snapshot_formula CHECK (
    subtotal_minor + shipping_total_minor + tax_total_minor - discount_total_minor = total_minor
    AND total_minor >= 0
    AND discount_total_minor <= subtotal_minor + shipping_total_minor + tax_total_minor
  ),
  CONSTRAINT orders_snapshot_tax_mode CHECK (
    tax_mode::text = pricing_config_version->>'taxMode'
    AND ((tax_mode = 'stripe_tax' AND tax_calculation_ref IS NOT NULL)
         OR (tax_mode = 'manual' AND tax_calculation_ref IS NULL))
  ),
  CONSTRAINT orders_refund_within_paid CHECK (refunded_amount_minor <= paid_amount_minor)
);
CREATE INDEX orders_status_expires_idx ON orders (status, expires_at);
CREATE INDEX orders_created_at_idx ON orders (created_at DESC);

CREATE TABLE order_items (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  variant_id uuid NOT NULL,
  product_id uuid NOT NULL,
  sku text NOT NULL CHECK (char_length(sku) BETWEEN 1 AND 64),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  options jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(options) = 'object'),
  unit_price_minor integer NOT NULL CHECK (unit_price_minor >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  line_subtotal_minor integer NOT NULL CHECK (line_subtotal_minor >= 0),
  discount_allocated_minor integer NOT NULL DEFAULT 0 CHECK (discount_allocated_minor >= 0)
);
CREATE INDEX order_items_order_idx ON order_items (order_id);

CREATE TABLE order_events (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  type lum_order_event_type NOT NULL,
  from_status lum_order_status,
  to_status lum_order_status,
  actor text NOT NULL CHECK (char_length(actor) BETWEEN 1 AND 100),
  request_id text CHECK (char_length(request_id) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_time_idx ON order_events (order_id, created_at);

CREATE TABLE order_notes (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 1000),
  operator_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shipments (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL UNIQUE REFERENCES orders (id),
  carrier text NOT NULL CHECK (char_length(carrier) BETWEEN 1 AND 100),
  tracking_number text NOT NULL CHECK (char_length(tracking_number) BETWEEN 1 AND 100),
  shipped_at timestamptz NOT NULL DEFAULT now(),
  operator_id uuid
);

CREATE TRIGGER orders_snapshot_immutable BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION lum_block_order_snapshot_mutation();
CREATE TRIGGER order_items_immutable BEFORE UPDATE OR DELETE ON order_items
  FOR EACH ROW EXECUTE FUNCTION lum_block_mutation();
CREATE TRIGGER order_events_append_only BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW EXECUTE FUNCTION lum_block_mutation();
CREATE TRIGGER order_notes_append_only BEFORE UPDATE OR DELETE ON order_notes
  FOR EACH ROW EXECUTE FUNCTION lum_block_mutation();

-- ---------------------------------------------------------------------------
-- Payments, attempts, webhook events (two-layer dedupe), refunds, reconciliation
-- ---------------------------------------------------------------------------

CREATE TABLE payments (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  provider lum_payment_provider NOT NULL,
  provider_payment_id text NOT NULL CHECK (char_length(provider_payment_id) BETWEEN 1 AND 64),
  provider_checkout_session_id text CHECK (char_length(provider_checkout_session_id) BETWEEN 1 AND 64),
  provider_charge_id text CHECK (char_length(provider_charge_id) BETWEEN 1 AND 64),
  amount_minor integer NOT NULL CHECK (amount_minor >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  status lum_payment_status NOT NULL DEFAULT 'pending',
  refunded_amount_minor integer NOT NULL DEFAULT 0 CHECK (refunded_amount_minor >= 0),
  failure_reason_safe_summary text CHECK (char_length(failure_reason_safe_summary) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_provider_fact_unique UNIQUE (provider, provider_payment_id),
  CONSTRAINT payments_refund_within_amount CHECK (refunded_amount_minor <= amount_minor)
);
-- Layer-2 dedupe: at most one successful payment fact per order (including refunded states).
CREATE UNIQUE INDEX payments_one_successful_per_order
  ON payments (order_id) WHERE status IN ('paid', 'partially_refunded', 'refunded');
CREATE TRIGGER payments_fact_immutable BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION lum_block_payment_fact_mutation();

CREATE TABLE payment_attempts (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  provider lum_payment_provider NOT NULL,
  provider_payment_id text CHECK (char_length(provider_payment_id) BETWEEN 1 AND 64),
  status lum_payment_attempt_status NOT NULL,
  failure_reason_safe_summary text CHECK (char_length(failure_reason_safe_summary) <= 300),
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webhook_events (
  id uuid PRIMARY KEY,
  provider lum_payment_provider NOT NULL,
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 64),
  type lum_webhook_event_type NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_status lum_webhook_processing_status NOT NULL DEFAULT 'received',
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  payload_digest char(64) NOT NULL CHECK (payload_digest ~ '^[0-9a-f]{64}$'),
  error_safe_summary text CHECK (char_length(error_safe_summary) <= 300),
  -- Layer-1 dedupe: composite unique, never event_id alone.
  CONSTRAINT webhook_events_provider_event_unique UNIQUE (provider, event_id)
);
CREATE INDEX webhook_events_status_idx ON webhook_events (processing_status, received_at);

CREATE TABLE refunds (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id),
  payment_id uuid NOT NULL REFERENCES payments (id),
  provider lum_payment_provider NOT NULL,
  provider_refund_id text NOT NULL CHECK (char_length(provider_refund_id) BETWEEN 1 AND 64),
  amount_minor integer NOT NULL CHECK (amount_minor >= 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  status lum_refund_status NOT NULL DEFAULT 'pending',
  reason text CHECK (char_length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refunds_provider_refund_unique UNIQUE (provider, provider_refund_id)
);
CREATE TRIGGER refunds_fact_immutable BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION lum_block_refund_fact_mutation();

CREATE TABLE payment_reconciliation_cases (
  id uuid PRIMARY KEY,
  order_id uuid REFERENCES orders (id),
  provider lum_payment_provider NOT NULL,
  provider_event_id text NOT NULL CHECK (char_length(provider_event_id) BETWEEN 1 AND 64),
  provider_payment_id text CHECK (char_length(provider_payment_id) BETWEEN 1 AND 64),
  provider_refund_id text CHECK (char_length(provider_refund_id) BETWEEN 1 AND 64),
  mismatch_type lum_mismatch_type NOT NULL,
  expected_snapshot_summary jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(expected_snapshot_summary) = 'object'),
  actual_external_facts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(actual_external_facts) = 'object'),
  status lum_reconciliation_status NOT NULL DEFAULT 'open',
  resolution_summary text CHECK (char_length(resolution_summary) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX reconciliation_cases_status_idx ON payment_reconciliation_cases (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Admin identity (C-07: no DB sessions, no default password), audit & outbox
-- ---------------------------------------------------------------------------

CREATE TABLE admin_users (
  id uuid PRIMARY KEY,
  login text NOT NULL UNIQUE CHECK (login = lower(login) AND char_length(login) BETWEEN 3 AND 254),
  -- C-07: Argon2id adaptive hash only; no plaintext or reversible credentials.
  password_hash text NOT NULL CHECK (char_length(password_hash) BETWEEN 1 AND 300),
  CONSTRAINT admin_users_argon2id_hash CHECK (
    password_hash ~ '^\$argon2id\$v=19\$m=[0-9]+,t=[0-9]+,p=[0-9]+\$[A-Za-z0-9+/_-]+\$[A-Za-z0-9+/_-]+$'
  ),
  role lum_admin_role NOT NULL DEFAULT 'read_only',
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 120),
  entity_type text NOT NULL CHECK (char_length(entity_type) BETWEEN 1 AND 120),
  entity_id uuid NOT NULL,
  before_safe_summary jsonb CHECK (before_safe_summary IS NULL OR jsonb_typeof(before_safe_summary) = 'object'),
  after_safe_summary jsonb CHECK (after_safe_summary IS NULL OR jsonb_typeof(after_safe_summary) = 'object'),
  request_id text NOT NULL CHECK (char_length(request_id) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION lum_block_mutation();

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY,
  template lum_email_template NOT NULL,
  order_id uuid NOT NULL REFERENCES orders (id),
  recipient text NOT NULL CHECK (char_length(recipient) <= 254),
  dedupe_key text NOT NULL UNIQUE CHECK (char_length(dedupe_key) BETWEEN 1 AND 200),
  status lum_email_outbox_status NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  provider_message_id text CHECK (char_length(provider_message_id) <= 200),
  last_error_safe_summary text CHECK (char_length(last_error_safe_summary) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX email_outbox_pending_idx ON email_outbox (status, created_at) WHERE status = 'pending';

CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY,
  scope_type lum_idempotency_scope_type NOT NULL,
  scope_id text NOT NULL CHECK (char_length(scope_id) BETWEEN 1 AND 128),
  method lum_idempotency_method NOT NULL,
  normalized_route text NOT NULL CHECK (char_length(normalized_route) BETWEEN 1 AND 300),
  key text NOT NULL CHECK (key ~ '^[A-Za-z0-9_-]{16,128}$'),
  request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  status lum_idempotency_status NOT NULL DEFAULT 'processing',
  response_status integer CHECK (response_status BETWEEN 100 AND 599),
  response_body_safe_snapshot text CHECK (char_length(response_body_safe_snapshot) <= 10000),
  resource_id uuid,
  locked_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT idempotency_scope_key_unique
    UNIQUE (scope_type, scope_id, method, normalized_route, key),
  CONSTRAINT idempotency_result_consistency CHECK (
    (status <> 'succeeded') OR (response_status IS NOT NULL AND resource_id IS NOT NULL)
  )
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);

-- Physical deletion of recorded facts is forbidden (P1-1). Seed/migration flows only INSERT.
CREATE TRIGGER orders_no_delete BEFORE DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION lum_block_delete();
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION lum_block_delete();
CREATE TRIGGER refunds_no_delete BEFORE DELETE ON refunds
  FOR EACH ROW EXECUTE FUNCTION lum_block_delete();
CREATE TRIGGER shipments_no_delete BEFORE DELETE ON shipments
  FOR EACH ROW EXECUTE FUNCTION lum_block_delete();
CREATE TRIGGER payment_attempts_no_delete BEFORE DELETE ON payment_attempts
  FOR EACH ROW EXECUTE FUNCTION lum_block_delete();
CREATE TRIGGER inventory_movements_no_delete BEFORE DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION lum_block_delete();

-- updated_at maintenance for mutable tables
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'products', 'product_variants', 'inventory_items', 'carts', 'cart_items',
    'coupons', 'coupon_redemptions', 'orders', 'payments', 'refunds',
    'admin_users', 'idempotency_keys'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I_set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION lum_set_updated_at()',
      tbl, tbl
    );
  END LOOP;
END;
$$;
