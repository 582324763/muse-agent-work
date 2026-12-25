-- Lumora T103 follow-up migration 0002: harden immutable fact primary keys.
-- P2-5: the three fact-guard functions created by 0001 must also reject
-- NEW.id IS DISTINCT FROM OLD.id, so orphaned orders/payments/refunds rows
-- cannot rewrite their primary key. 0001 stays byte-identical because
-- schema_migrations records its sha256. The existing BEFORE UPDATE triggers
-- reference these function names, so CREATE OR REPLACE updates their behavior
-- without recreating triggers or touching any table.
-- Execution: pnpm db:migrate (local/test environments only).

CREATE OR REPLACE FUNCTION lum_block_order_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Frozen order snapshot and confirmed order state cannot be rewritten';
  END IF;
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

CREATE OR REPLACE FUNCTION lum_block_payment_fact_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Confirmed payment fact fields cannot be rewritten';
  END IF;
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

CREATE OR REPLACE FUNCTION lum_block_refund_fact_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Recorded refund fact fields cannot be rewritten';
  END IF;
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
