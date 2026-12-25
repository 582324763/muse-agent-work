-- T103 negative contract tests for PostgreSQL 16 (requires migrated + seeded DB).
-- Every statement runs inside a rolled-back transaction; no persistent writes.
-- Any missing rejection raises NEGATIVE_TEST_FAILED and aborts psql (ON_ERROR_STOP=1).

BEGIN;

-- P0-1: versioned configuration business columns reject in-place updates.
DO $$
BEGIN
  BEGIN
    UPDATE exchange_rates SET rate = '0.99000000'
      WHERE id = '75000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: exchange_rates.rate was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE tax_rate_rules SET rate_bp = 825
      WHERE id = '73000000-0000-4000-8000-000000000005';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: tax_rate_rules.rate_bp was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE shipping_rules SET fixed_rate_minor = 999
      WHERE id = '71000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: shipping_rules.fixed_rate_minor was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE tax_settings SET mode = 'stripe_tax'
      WHERE id = '72000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: tax_settings.mode was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE shipping_zones SET name = 'Renamed Zone'
      WHERE id = '70000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: shipping_zones.name was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- Country code validation covers UPDATE (invalid lowercase code).
DO $$
BEGIN
  BEGIN
    UPDATE shipping_zones SET countries = ARRAY['us']::text[]
      WHERE id = '70000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: shipping_zones.countries UPDATE was not validated';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- Valid country codes still cannot rewrite the immutable countries column.
DO $$
BEGIN
  BEGIN
    UPDATE shipping_zones SET countries = ARRAY['US', 'CA']::text[]
      WHERE id = '70000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: shipping_zones.countries UPDATE was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- updated_by / updated_at are not business-updatable.
DO $$
BEGIN
  BEGIN
    UPDATE tax_rate_rules
       SET updated_by = '80000000-0000-4000-8000-000000000099'
      WHERE id = '73000000-0000-4000-8000-000000000005';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: tax_rate_rules.updated_by was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE exchange_rates SET updated_at = '2027-01-01T00:00:00Z'
      WHERE id = '75000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: exchange_rates.updated_at was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- effective_to must be later than effective_from.
DO $$
BEGIN
  BEGIN
    UPDATE exchange_rates SET effective_to = '2025-01-01T00:00:00Z'
      WHERE id = '75000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: effective_to earlier than effective_from accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- P2-4: enabled exchange-rate intervals for the same (base, quote) must not overlap (EXCLUDE).
DO $$
BEGIN
  BEGIN
    INSERT INTO exchange_rates (
      id, base_currency, quote_currency, rate, source, effective_from, version, enabled
    ) VALUES (
      '75000000-0000-4000-8000-000000000099', 'USD', 'EUR', '0.91000000',
      'negative_contract_overlap', '2026-06-01T00:00:00Z', 'er-neg-overlap', true
    );
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: overlapping enabled exchange_rates interval was allowed';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
END $$;

-- P1-1: seed a minimal fact chain inside this transaction, then prove DELETE is refused.
INSERT INTO orders (
  id, order_number, status, email, address, currency,
  price_snapshot_version, subtotal_minor, discount_total_minor, shipping_total_minor,
  tax_total_minor, total_minor, tax_mode, pricing_config_version,
  shipping_zone_id, shipping_rule_id, tax_rule_id, price_snapshot_frozen_at,
  paid_amount_minor, expires_at, paid_at
) VALUES (
  '80000000-0000-4000-8000-000000000001', 'LM-20261224-0001', 'paid',
  'neg-test@example.com', '{}'::jsonb, 'USD',
  1, 2400, 0, 600, 0, 3000, 'manual', '{"taxMode":"manual"}'::jsonb,
  '70000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000005', '2026-12-24T00:00:00Z',
  3000, '2026-12-24T01:00:00Z', '2026-12-24T00:10:00Z'
);

INSERT INTO payments (
  id, order_id, provider, provider_payment_id, amount_minor, currency, status
) VALUES (
  '81000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001',
  'stripe', 'pi_neg_contract_1', 3000, 'USD', 'paid'
);

INSERT INTO refunds (
  id, order_id, payment_id, provider, provider_refund_id, amount_minor, currency, status
) VALUES (
  '82000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001',
  '81000000-0000-4000-8000-000000000001', 'stripe', 're_neg_contract_1', 100, 'USD',
  'succeeded'
);

INSERT INTO shipments (id, order_id, carrier, tracking_number)
VALUES (
  '83000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001',
  'UPS', '1ZNEGTEST'
);

INSERT INTO payment_attempts (id, order_id, provider, status)
VALUES (
  '84000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001',
  'stripe', 'succeeded'
);

INSERT INTO inventory_movements (id, variant_id, delta_on_hand, delta_reserved, reason)
VALUES (
  '85000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
  0, 0, 'reconcile'
);

DO $$
BEGIN
  BEGIN
    DELETE FROM refunds WHERE id = '82000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: refunds DELETE was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    DELETE FROM payments WHERE id = '81000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: payments DELETE was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    DELETE FROM orders WHERE id = '80000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: orders DELETE was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    DELETE FROM shipments WHERE id = '83000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: shipments DELETE was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    DELETE FROM payment_attempts WHERE id = '84000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: payment_attempts DELETE was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    DELETE FROM inventory_movements WHERE id = '85000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: inventory_movements DELETE was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- P2-5: immutable fact primary keys reject UPDATE ... SET id (0002 hardening).
DO $$
BEGIN
  BEGIN
    UPDATE orders SET id = '80000000-0000-4000-8000-0000000000a1'
      WHERE id = '80000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: orders.id was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE payments SET id = '81000000-0000-4000-8000-0000000000a1'
      WHERE id = '81000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: payments.id was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE refunds SET id = '82000000-0000-4000-8000-0000000000a1'
      WHERE id = '82000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: refunds.id was mutable';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- Illegal order status transition (paid -> pending_payment).
DO $$
BEGIN
  BEGIN
    UPDATE orders SET status = 'pending_payment'
      WHERE id = '80000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: illegal order status transition was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

-- Non-USD settlement currency.
DO $$
BEGIN
  BEGIN
    INSERT INTO product_variants (id, product_id, sku, title, price_minor, currency)
    VALUES (
      '90000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000001',
      'LUM-NEG-EUR', 'Negative EUR', 100, 'EUR'
    );
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: non-USD product_variant was allowed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- Over-inventory reservation.
DO $$
BEGIN
  BEGIN
    UPDATE inventory_items SET reserved = on_hand + 1
      WHERE variant_id = '40000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: over-inventory reservation was allowed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- Duplicate webhook (provider, event_id).
DO $$
BEGIN
  BEGIN
    INSERT INTO webhook_events (id, provider, event_id, type, payload_digest)
    VALUES (
      '90000000-0000-4000-8000-000000000021', 'stripe', 'evt_neg_dup',
      'checkout.session.completed',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    );
    INSERT INTO webhook_events (id, provider, event_id, type, payload_digest)
    VALUES (
      '90000000-0000-4000-8000-000000000022', 'stripe', 'evt_neg_dup',
      'checkout.session.completed',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    );
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: duplicate webhook event was allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;

ROLLBACK;

-- Positive whitelist checks: true -> false and one-time effective_to (later than effective_from).
BEGIN;

UPDATE exchange_rates SET enabled = false
  WHERE id = '75000000-0000-4000-8000-000000000001';

UPDATE exchange_rates SET effective_to = '2027-01-01T00:00:00Z'
  WHERE id = '75000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  BEGIN
    UPDATE exchange_rates SET enabled = true
      WHERE id = '75000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: re-enabling a disabled version was allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE exchange_rates SET effective_to = '2028-01-01T00:00:00Z'
      WHERE id = '75000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'NEGATIVE_TEST_FAILED: effective_to was assigned twice';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'NEGATIVE_TEST_FAILED:%' THEN RAISE; END IF;
  END;
END $$;

ROLLBACK;
