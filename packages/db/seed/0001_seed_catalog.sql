-- Lumora T103 idempotent seed data (20 active products / 20 SKUs across 3 categories).
-- Synthetic catalog, pricing config, display-only FX and one demo coupon; no real customer data,
-- no secrets, and NO default admin user (C-07: first admin is initialized once by Codex/user).

-- ---------------------------------------------------------------------------
-- 3 categories (D1: scents / storage / desk; design.md uses /collections/scents)
-- ---------------------------------------------------------------------------

INSERT INTO categories (id, slug, name, description, sort_order, created_at, updated_at) VALUES
  ('20000000-0000-4000-8000-000000000001', 'scents', 'Home Scents', 'Candles, diffusers and room fragrances.', 1, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'),
  ('20000000-0000-4000-8000-000000000002', 'storage', 'Home Storage', 'Baskets, trays and organizers for everyday living.', 2, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'),
  ('20000000-0000-4000-8000-000000000003', 'desk', 'Desk Objects', 'Considered small objects for a calmer workspace.', 3, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 20 products, 20 variants (USD integer minor units), 20 images, 20 inventory rows
-- ---------------------------------------------------------------------------

WITH catalog_seed(idx, slug, title, description, category_slug, price_minor, sku, options, on_hand, low_stock_threshold) AS (
  VALUES
    (1,  'lavender-soy-candle',         'Lavender Soy Candle',        'Hand-poured soy wax with calming lavender notes.',        'scents',  2400, 'LUM-SC-LAV-200', '{"scent":"lavender","size":"200g"}'::jsonb,  60, 5),
    (2,  'cedarwood-soy-candle',        'Cedarwood Soy Candle',       'Warm cedar and cypress in a reusable glass vessel.',       'scents',  2600, 'LUM-SC-CED-200', '{"scent":"cedarwood","size":"200g"}'::jsonb, 48, 5),
    (3,  'eucalyptus-reed-diffuser',    'Eucalyptus Reed Diffuser',   'Continuous botanical fragrance with natural rattan reeds.', 'scents',  3200, 'LUM-SC-EUC-100', '{"scent":"eucalyptus","size":"100ml"}'::jsonb, 35, 5),
    (4,  'amber-vanity-candle',         'Amber Vanity Candle',        'Soft amber and vanilla in a low-profile ceramic cup.',     'scents',  2200, 'LUM-SC-AMB-150', '{"scent":"amber","size":"150g"}'::jsonb,     42, 5),
    (5,  'linen-room-spray',            'Linen Room Spray',           'Light linen mist for bedding and living spaces.',          'scents',  1800, 'LUM-SC-LIN-100', '{"scent":"linen","size":"100ml"}'::jsonb,    55, 5),
    (6,  'sandalwood-incense-cones',    'Sandalwood Incense Cones',   'Slow-burning sandalwood cones with a ceramic holder.',     'scents',  1400, 'LUM-SC-SAN-030', '{"scent":"sandalwood","count":"30"}'::jsonb,  4, 5),
    (7,  'fig-wax-melt-set',            'Fig Wax Melt Set',           'Six hand-poured green fig wax melts.',                     'scents',  1600, 'LUM-SC-FIG-006', '{"scent":"fig","count":"6"}'::jsonb,         30, 5),
    (8,  'linen-storage-basket',        'Linen Storage Basket',       'Breathable woven linen basket with reinforced handles.',   'storage', 3800, 'LUM-ST-LIN-M',   '{"material":"linen","size":"M"}'::jsonb,     25, 5),
    (9,  'stacking-acrylic-tray',       'Stacking Acrylic Tray',      'Clear modular tray for vanity or desk essentials.',        'storage', 2900, 'LUM-ST-ACR-M',   '{"material":"acrylic","size":"M"}'::jsonb,   40, 5),
    (10, 'wooden-entryway-organizer',   'Wooden Entryway Organizer',  'Solid oak catchall with key and mail compartments.',       'storage', 4500, 'LUM-ST-WOD-01',  '{"material":"oak","size":"one-size"}'::jsonb, 18, 5),
    (11, 'woven-cotton-bin',            'Woven Cotton Bin',           'Collapsible cotton rope bin for shelves and closets.',     'storage', 3400, 'LUM-ST-WOV-L',   '{"material":"cotton","size":"L"}'::jsonb,    22, 5),
    (12, 'drawer-divider-set',          'Drawer Divider Set',         'Four adjustable bamboo drawer dividers.',                 'storage', 2100, 'LUM-ST-DIV-04',  '{"material":"bamboo","count":"4"}'::jsonb,   50, 5),
    (13, 'wall-mounted-mail-rack',      'Wall-Mounted Mail Rack',     'Slim wall rack for letters and daily essentials.',         'storage', 3600, 'LUM-ST-MLR-01',  '{"material":"steel","size":"one-size"}'::jsonb, 3, 5),
    (14, 'minimalist-jar-set',          'Minimalist Jar Set',         'Three matte ceramic jars with airtight lids.',             'storage', 2700, 'LUM-ST-JAR-03',  '{"material":"ceramic","count":"3"}'::jsonb,  33, 5),
    (15, 'oak-pen-holder',              'Oak Pen Holder',             'Turned oak desk cup with a felt-lined base.',               'desk',    2400, 'LUM-DK-OAK-01',  '{"material":"oak","size":"one-size"}'::jsonb, 45, 5),
    (16, 'matte-ceramic-mug',           'Matte Ceramic Mug',          'Stoneware mug with a comfortable rounded handle.',         'desk',    1900, 'LUM-DK-CER-350', '{"material":"stoneware","size":"350ml"}'::jsonb, 62, 5),
    (17, 'leather-desk-mat',            'Leather Desk Mat',           'Full-grain leather mat with a softly stitched edge.',       'desk',    4200, 'LUM-DK-LEA-L',   '{"material":"leather","size":"L"}'::jsonb,   20, 5),
    (18, 'brass-bookmark-set',          'Brass Bookmark Set',         'Two brushed brass bookmarks in a linen sleeve.',           'desk',    1200, 'LUM-DK-BRS-02',  '{"material":"brass","count":"2"}'::jsonb,    70, 5),
    (19, 'foldable-laptop-stand',       'Foldable Laptop Stand',      'Lightweight aluminum stand with three height settings.',   'desk',    4800, 'LUM-DK-LAP-01',  '{"material":"aluminum","size":"one-size"}'::jsonb, 15, 5),
    (20, 'desk-cable-clip-set',         'Desk Cable Clip Set',        'Four silicone cable clips for tidy desk edges.',           'desk',    1100, 'LUM-DK-CBL-04',  '{"material":"silicone","count":"4"}'::jsonb,  3, 5)
),
seed_rows AS (
  SELECT
    s.idx,
    ('30000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS product_id,
    ('40000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS variant_id,
    ('50000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS image_id,
    ('60000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS movement_id,
    c.id AS category_id,
    s.slug, s.title, s.description, s.price_minor, s.sku, s.options,
    s.on_hand, s.low_stock_threshold,
    'products/' || s.slug || '/main.webp' AS r2_key,
    'https://cdn.lumora.shop/products/' || s.slug || '/main.webp' AS image_url
  FROM catalog_seed s
  JOIN categories c ON c.slug = s.category_slug
)
INSERT INTO products (id, slug, title, description, category_id, status, seo_title, seo_description, created_at, updated_at)
SELECT product_id, slug, title, description, category_id, 'active', title || ' | Lumora', description,
       '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'
FROM seed_rows
ON CONFLICT (id) DO NOTHING;

WITH catalog_seed(idx, slug, title, description, category_slug, price_minor, sku, options, on_hand, low_stock_threshold) AS (
  VALUES
    (1,  'lavender-soy-candle',         'Lavender Soy Candle',        'Hand-poured soy wax with calming lavender notes.',        'scents',  2400, 'LUM-SC-LAV-200', '{"scent":"lavender","size":"200g"}'::jsonb,  60, 5),
    (2,  'cedarwood-soy-candle',        'Cedarwood Soy Candle',       'Warm cedar and cypress in a reusable glass vessel.',       'scents',  2600, 'LUM-SC-CED-200', '{"scent":"cedarwood","size":"200g"}'::jsonb, 48, 5),
    (3,  'eucalyptus-reed-diffuser',    'Eucalyptus Reed Diffuser',   'Continuous botanical fragrance with natural rattan reeds.', 'scents',  3200, 'LUM-SC-EUC-100', '{"scent":"eucalyptus","size":"100ml"}'::jsonb, 35, 5),
    (4,  'amber-vanity-candle',         'Amber Vanity Candle',        'Soft amber and vanilla in a low-profile ceramic cup.',     'scents',  2200, 'LUM-SC-AMB-150', '{"scent":"amber","size":"150g"}'::jsonb,     42, 5),
    (5,  'linen-room-spray',            'Linen Room Spray',           'Light linen mist for bedding and living spaces.',          'scents',  1800, 'LUM-SC-LIN-100', '{"scent":"linen","size":"100ml"}'::jsonb,    55, 5),
    (6,  'sandalwood-incense-cones',    'Sandalwood Incense Cones',   'Slow-burning sandalwood cones with a ceramic holder.',     'scents',  1400, 'LUM-SC-SAN-030', '{"scent":"sandalwood","count":"30"}'::jsonb,  4, 5),
    (7,  'fig-wax-melt-set',            'Fig Wax Melt Set',           'Six hand-poured green fig wax melts.',                     'scents',  1600, 'LUM-SC-FIG-006', '{"scent":"fig","count":"6"}'::jsonb,         30, 5),
    (8,  'linen-storage-basket',        'Linen Storage Basket',       'Breathable woven linen basket with reinforced handles.',   'storage', 3800, 'LUM-ST-LIN-M',   '{"material":"linen","size":"M"}'::jsonb,     25, 5),
    (9,  'stacking-acrylic-tray',       'Stacking Acrylic Tray',      'Clear modular tray for vanity or desk essentials.',        'storage', 2900, 'LUM-ST-ACR-M',   '{"material":"acrylic","size":"M"}'::jsonb,   40, 5),
    (10, 'wooden-entryway-organizer',   'Wooden Entryway Organizer',  'Solid oak catchall with key and mail compartments.',       'storage', 4500, 'LUM-ST-WOD-01',  '{"material":"oak","size":"one-size"}'::jsonb, 18, 5),
    (11, 'woven-cotton-bin',            'Woven Cotton Bin',           'Collapsible cotton rope bin for shelves and closets.',     'storage', 3400, 'LUM-ST-WOV-L',   '{"material":"cotton","size":"L"}'::jsonb,    22, 5),
    (12, 'drawer-divider-set',          'Drawer Divider Set',         'Four adjustable bamboo drawer dividers.',                 'storage', 2100, 'LUM-ST-DIV-04',  '{"material":"bamboo","count":"4"}'::jsonb,   50, 5),
    (13, 'wall-mounted-mail-rack',      'Wall-Mounted Mail Rack',     'Slim wall rack for letters and daily essentials.',         'storage', 3600, 'LUM-ST-MLR-01',  '{"material":"steel","size":"one-size"}'::jsonb, 3, 5),
    (14, 'minimalist-jar-set',          'Minimalist Jar Set',         'Three matte ceramic jars with airtight lids.',             'storage', 2700, 'LUM-ST-JAR-03',  '{"material":"ceramic","count":"3"}'::jsonb,  33, 5),
    (15, 'oak-pen-holder',              'Oak Pen Holder',             'Turned oak desk cup with a felt-lined base.',               'desk',    2400, 'LUM-DK-OAK-01',  '{"material":"oak","size":"one-size"}'::jsonb, 45, 5),
    (16, 'matte-ceramic-mug',           'Matte Ceramic Mug',          'Stoneware mug with a comfortable rounded handle.',         'desk',    1900, 'LUM-DK-CER-350', '{"material":"stoneware","size":"350ml"}'::jsonb, 62, 5),
    (17, 'leather-desk-mat',            'Leather Desk Mat',           'Full-grain leather mat with a softly stitched edge.',       'desk',    4200, 'LUM-DK-LEA-L',   '{"material":"leather","size":"L"}'::jsonb,   20, 5),
    (18, 'brass-bookmark-set',          'Brass Bookmark Set',         'Two brushed brass bookmarks in a linen sleeve.',           'desk',    1200, 'LUM-DK-BRS-02',  '{"material":"brass","count":"2"}'::jsonb,    70, 5),
    (19, 'foldable-laptop-stand',       'Foldable Laptop Stand',      'Lightweight aluminum stand with three height settings.',   'desk',    4800, 'LUM-DK-LAP-01',  '{"material":"aluminum","size":"one-size"}'::jsonb, 15, 5),
    (20, 'desk-cable-clip-set',         'Desk Cable Clip Set',        'Four silicone cable clips for tidy desk edges.',           'desk',    1100, 'LUM-DK-CBL-04',  '{"material":"silicone","count":"4"}'::jsonb,  3, 5)
),
seed_rows AS (
  SELECT
    s.idx,
    ('30000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS product_id,
    ('40000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS variant_id,
    ('50000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS image_id,
    ('60000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid AS movement_id,
    s.title, s.price_minor, s.sku, s.options, s.on_hand, s.low_stock_threshold,
    'products/' || s.slug || '/main.webp' AS r2_key,
    'https://cdn.lumora.shop/products/' || s.slug || '/main.webp' AS image_url
  FROM catalog_seed s
)
INSERT INTO product_variants (id, product_id, sku, title, options, price_minor, currency, active, created_at, updated_at)
SELECT variant_id, product_id, sku, title, options, price_minor, 'USD', true,
       '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'
FROM seed_rows
ON CONFLICT (id) DO NOTHING;

WITH catalog_seed(idx, slug, title) AS (
  VALUES
    (1,  'lavender-soy-candle',         'Lavender Soy Candle'),
    (2,  'cedarwood-soy-candle',        'Cedarwood Soy Candle'),
    (3,  'eucalyptus-reed-diffuser',    'Eucalyptus Reed Diffuser'),
    (4,  'amber-vanity-candle',         'Amber Vanity Candle'),
    (5,  'linen-room-spray',            'Linen Room Spray'),
    (6,  'sandalwood-incense-cones',    'Sandalwood Incense Cones'),
    (7,  'fig-wax-melt-set',            'Fig Wax Melt Set'),
    (8,  'linen-storage-basket',        'Linen Storage Basket'),
    (9,  'stacking-acrylic-tray',       'Stacking Acrylic Tray'),
    (10, 'wooden-entryway-organizer',   'Wooden Entryway Organizer'),
    (11, 'woven-cotton-bin',            'Woven Cotton Bin'),
    (12, 'drawer-divider-set',          'Drawer Divider Set'),
    (13, 'wall-mounted-mail-rack',      'Wall-Mounted Mail Rack'),
    (14, 'minimalist-jar-set',          'Minimalist Jar Set'),
    (15, 'oak-pen-holder',              'Oak Pen Holder'),
    (16, 'matte-ceramic-mug',           'Matte Ceramic Mug'),
    (17, 'leather-desk-mat',            'Leather Desk Mat'),
    (18, 'brass-bookmark-set',          'Brass Bookmark Set'),
    (19, 'foldable-laptop-stand',       'Foldable Laptop Stand'),
    (20, 'desk-cable-clip-set',         'Desk Cable Clip Set')
)
INSERT INTO product_images (id, product_id, r2_key, url, alt, sort_order)
SELECT
  ('50000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid,
  ('30000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid,
  'products/' || s.slug || '/main.webp',
  'https://cdn.lumora.shop/products/' || s.slug || '/main.webp',
  s.title,
  0
FROM catalog_seed s
ON CONFLICT (id) DO NOTHING;

WITH catalog_seed(idx, sku, on_hand, low_stock_threshold) AS (
  VALUES
    (1,  'LUM-SC-LAV-200', 60, 5),
    (2,  'LUM-SC-CED-200', 48, 5),
    (3,  'LUM-SC-EUC-100', 35, 5),
    (4,  'LUM-SC-AMB-150', 42, 5),
    (5,  'LUM-SC-LIN-100', 55, 5),
    (6,  'LUM-SC-SAN-030',  4, 5),
    (7,  'LUM-SC-FIG-006', 30, 5),
    (8,  'LUM-ST-LIN-M',   25, 5),
    (9,  'LUM-ST-ACR-M',   40, 5),
    (10, 'LUM-ST-WOD-01',  18, 5),
    (11, 'LUM-ST-WOV-L',   22, 5),
    (12, 'LUM-ST-DIV-04',  50, 5),
    (13, 'LUM-ST-MLR-01',   3, 5),
    (14, 'LUM-ST-JAR-03',  33, 5),
    (15, 'LUM-DK-OAK-01',  45, 5),
    (16, 'LUM-DK-CER-350', 62, 5),
    (17, 'LUM-DK-LEA-L',   20, 5),
    (18, 'LUM-DK-BRS-02',  70, 5),
    (19, 'LUM-DK-LAP-01',  15, 5),
    (20, 'LUM-DK-CBL-04',   3, 5)
)
INSERT INTO inventory_items (variant_id, sku, on_hand, reserved, low_stock_threshold, updated_at)
SELECT
  ('40000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid,
  s.sku, s.on_hand, 0, s.low_stock_threshold, '2026-12-24T00:00:00Z'
FROM catalog_seed s
ON CONFLICT (variant_id) DO NOTHING;

WITH catalog_seed(idx, on_hand) AS (
  VALUES
    (1, 60), (2, 48), (3, 35), (4, 42), (5, 55),
    (6,  4), (7, 30), (8, 25), (9, 40), (10, 18),
    (11, 22), (12, 50), (13, 3), (14, 33), (15, 45),
    (16, 62), (17, 20), (18, 70), (19, 15), (20, 3)
)
INSERT INTO inventory_movements (id, variant_id, delta_on_hand, delta_reserved, reason, created_at)
SELECT
  ('60000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid,
  ('40000000-0000-4000-8000-' || lpad(s.idx::text, 12, '0'))::uuid,
  s.on_hand, 0, 'seed', '2026-12-24T00:00:00Z'
FROM catalog_seed s
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Versioned shipping / tax / pricing bundle (manual tax authoritative by default)
-- ---------------------------------------------------------------------------

INSERT INTO shipping_zones (
  id, name, countries, priority, enabled, version, effective_from, effective_to, updated_at
) VALUES (
  '70000000-0000-4000-8000-000000000001', 'US Standard', ARRAY['US']::text[], 10, true, 'v1',
  '2026-01-01T00:00:00Z', NULL, '2026-12-24T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO shipping_rules (
  id, zone_id, code, name, fixed_rate_minor, currency, free_shipping_threshold_minor,
  enabled, version, effective_from, effective_to, updated_at
) VALUES (
  '71000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001',
  'standard_us', 'Standard US Shipping', 600, 'USD', 5000,
  true, 'v1', '2026-01-01T00:00:00Z', NULL, '2026-12-24T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO tax_settings (id, mode, enabled, version, effective_from, updated_at) VALUES (
  '72000000-0000-4000-8000-000000000001', 'manual', true, 'v1',
  '2026-01-01T00:00:00Z', '2026-12-24T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

-- Explicit 0% baseline rate for every US state + DC; no silent zero fallback (C-04).
WITH states(state) AS (
  VALUES ('AL'), ('AK'), ('AZ'), ('AR'), ('CA'), ('CO'), ('CT'), ('DE'), ('DC'), ('FL'),
         ('GA'), ('HI'), ('ID'), ('IL'), ('IN'), ('IA'), ('KS'), ('KY'), ('LA'), ('ME'),
         ('MD'), ('MA'), ('MI'), ('MN'), ('MS'), ('MO'), ('MT'), ('NE'), ('NV'), ('NH'),
         ('NJ'), ('NM'), ('NY'), ('NC'), ('ND'), ('OH'), ('OK'), ('OR'), ('PA'), ('RI'),
         ('SC'), ('SD'), ('TN'), ('TX'), ('UT'), ('VT'), ('VA'), ('WA'), ('WV'), ('WI'), ('WY')
), numbered AS (
  SELECT state, row_number() OVER (ORDER BY state) AS rn FROM states
)
INSERT INTO tax_rate_rules (
  id, country, state, rate_bp, applies_to_goods, applies_to_shipping,
  enabled, version, effective_from, effective_to, updated_at
)
SELECT
  ('73000000-0000-4000-8000-' || lpad(rn::text, 12, '0'))::uuid,
  'US', state, 0, true, false, true, 'v1',
  '2026-01-01T00:00:00Z', NULL, '2026-12-24T00:00:00Z'
FROM numbered
ON CONFLICT (id) DO NOTHING;

-- No state-specific tax_rule_id is bound in the seed: manual-mode rule selection is
-- resolved per order shipping address at runtime, and the authoritative production
-- manual tax policy remains a Codex decision (not asserted by this seed).
INSERT INTO pricing_config_versions (
  id, version, shipping_zone_id, shipping_zone_version, shipping_rule_id, shipping_rule_version,
  tax_settings_id, tax_settings_version, tax_mode, tax_rule_id, tax_rule_version, created_at
) VALUES (
  '74000000-0000-4000-8000-000000000001', 'pcv-1',
  '70000000-0000-4000-8000-000000000001', 'v1',
  '71000000-0000-4000-8000-000000000001', 'v1',
  '72000000-0000-4000-8000-000000000001', 'v1',
  'manual', NULL, NULL,
  '2026-12-24T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

-- Display-only exchange rates (C-08; never used for settlement/refund/reconciliation).
INSERT INTO exchange_rates (
  id, base_currency, quote_currency, rate, source, effective_from, effective_to,
  version, enabled, updated_at
) VALUES
  ('75000000-0000-4000-8000-000000000001', 'USD', 'EUR', '0.92000000', 'admin_manual_seed',
   '2026-01-01T00:00:00Z', NULL, 'er-eur-v1', true, '2026-12-24T00:00:00Z'),
  ('75000000-0000-4000-8000-000000000002', 'USD', 'GBP', '0.79000000', 'admin_manual_seed',
   '2026-01-01T00:00:00Z', NULL, 'er-gbp-v1', true, '2026-12-24T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- Single coupon per order, no stacking (C-06).
INSERT INTO coupons (
  id, code, type, discount_bp, min_subtotal_minor, max_discount_minor,
  starts_at, ends_at, usage_limit, used_count, reserved_count, active, created_at, updated_at
) VALUES (
  '76000000-0000-4000-8000-000000000001', 'WELCOME10', 'percentage', 1000, 0, 1000,
  '2026-01-01T00:00:00Z', '2027-12-31T23:59:59Z', 100, 0, 0, true,
  '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

-- No admin_users row is seeded: C-07 forbids default passwords; first admin is
-- initialized once by Codex/user with an Argon2id hash outside this repository.
