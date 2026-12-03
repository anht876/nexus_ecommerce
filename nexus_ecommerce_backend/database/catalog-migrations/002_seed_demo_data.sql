-- Migration: 002_seed_demo_data
-- Consolidated demo seed. Replaces the original 006 + 013.
--
-- Skipped by `npm run catalog:migrate` (filename contains "seed").
-- Only runs when `npm run catalog:setup` runs without --migrate-only.
--
-- All UUIDs use proper v4 version/variant nibbles (4xxx / 8xxx) so that
-- class-validator @IsUUID() and ParseUUIDPipe({version:'4'}) accept them.
-- Idempotent (ON CONFLICT DO NOTHING / DO UPDATE).

-- ─── Categories ──────────────────────────────────────────────────────────────
INSERT INTO
    catalog.categories (
        id,
        name,
        slug,
        description,
        sort_order,
        depth
    )
VALUES (
        '11111111-1111-4111-8111-111111111111',
        'Electronics',
        'electronics',
        'Electronic devices and accessories',
        10,
        0
    ),
    (
        '11111111-1111-4111-8111-111111111112',
        'Smartphones',
        'smartphones',
        'Mobile phones and tablets',
        20,
        0
    ),
    (
        '11111111-1111-4111-8111-111111111113',
        'Laptops',
        'laptops',
        'Laptops and notebooks',
        30,
        0
    ),
    (
        '11111111-1111-4111-8111-111111111114',
        'Fashion',
        'fashion',
        'Clothing and accessories',
        40,
        0
    ),
    (
        '11111111-1111-4111-8111-111111111115',
        'Home & Living',
        'home-living',
        'Home decor and furniture',
        50,
        0
    ) ON CONFLICT DO NOTHING;

UPDATE catalog.categories
SET
    parent_id = '11111111-1111-4111-8111-111111111111'
WHERE
    id IN (
        '11111111-1111-4111-8111-111111111112',
        '11111111-1111-4111-8111-111111111113'
    )
    AND parent_id IS NULL;

-- Recompute depth from the actual parent/child topology.
WITH RECURSIVE
    tree AS (
        SELECT id, 0 AS computed_depth
        FROM catalog.categories
        WHERE
            parent_id IS NULL
        UNION ALL
        SELECT c.id, t.computed_depth + 1
        FROM catalog.categories c
            JOIN tree t ON c.parent_id = t.id
    )
UPDATE catalog.categories
SET
    depth = tree.computed_depth
FROM tree
WHERE
    catalog.categories.id = tree.id
    AND catalog.categories.depth IS DISTINCT
FROM tree.computed_depth;

-- ─── Products ────────────────────────────────────────────────────────────────
INSERT INTO
    catalog.products (
        id,
        name,
        slug,
        description,
        category_id,
        brand,
        status
    )
VALUES (
        '22222222-2222-4222-8222-222222222222',
        'iPhone 15 Pro Max 256GB',
        'iphone-15-pro-max-256gb',
        'Apple flagship smartphone with A17 Pro chip.',
        '11111111-1111-4111-8111-111111111112',
        'Apple',
        'ACTIVE'
    ),
    (
        '22222222-2222-4222-8222-222222222223',
        'Samsung Galaxy S24 Ultra',
        'samsung-galaxy-s24-ultra',
        'Samsung flagship with built-in S-Pen.',
        '11111111-1111-4111-8111-111111111112',
        'Samsung',
        'ACTIVE'
    ),
    (
        '22222222-2222-4222-8222-222222222224',
        'MacBook Pro 14" M3 Pro',
        'macbook-pro-14-m3-pro',
        'Apple laptop with M3 Pro chip, 18GB RAM.',
        '11111111-1111-4111-8111-111111111113',
        'Apple',
        'ACTIVE'
    ) ON CONFLICT DO NOTHING;

-- ─── SKUs ────────────────────────────────────────────────────────────────────
INSERT INTO catalog.product_skus (id, product_id, sku_code, attributes, price) VALUES
  ('33333333-3333-4333-8333-333333333331',
   '22222222-2222-4222-8222-222222222222',
   'APPLE-IP15PROMAX-256-BLK',
   '{"color": "Black Titanium", "storage": "256GB"}'::jsonb,
   33990000),
  ('33333333-3333-4333-8333-333333333332',
   '22222222-2222-4222-8222-222222222222',
   'APPLE-IP15PROMAX-256-WHT',
   '{"color": "White Titanium", "storage": "256GB"}'::jsonb,
   33990000),
  ('33333333-3333-4333-8333-333333333333',
   '22222222-2222-4222-8222-222222222223',
   'SAMSUNG-S24ULTRA-256-BLK',
   '{"color": "Titanium Black", "storage": "256GB"}'::jsonb,
   29990000),
  ('33333333-3333-4333-8333-333333333334',
   '22222222-2222-4222-8222-222222222224',
   'APPLE-MBP14-M3PRO-18-512',
   '{"ram": "18GB", "storage": "512GB SSD", "color": "Space Black"}'::jsonb,
   55990000)
ON CONFLICT DO NOTHING;

-- ─── Projection bootstrap ────────────────────────────────────────────────────
INSERT INTO catalog.product_catalog_projection
  (sku_id, product_id, product_name, product_slug, category_id, category_name, brand, sku_code, price, attributes)
SELECT
  s.id::text,
  p.id,
  p.name,
  p.slug,
  p.category_id,
  c.name,
  p.brand,
  s.sku_code,
  s.price,
  s.attributes
FROM catalog.product_skus s
JOIN catalog.products p ON p.id = s.product_id
LEFT JOIN catalog.categories c ON c.id = p.category_id
WHERE s.is_deleted = FALSE
  AND p.is_deleted = FALSE
  AND p.id IN (
    '22222222-2222-4222-8222-222222222222',
    '22222222-2222-4222-8222-222222222223',
    '22222222-2222-4222-8222-222222222224'
  )
ON CONFLICT (sku_id) DO NOTHING;

-- ─── AC4 demo: block archive/delete on iPhone (from migration 013) ──────────
INSERT INTO
    catalog.product_active_references (
        product_id,
        reference_type,
        reference_id,
        is_active,
        reason,
        source_event_id
    )
VALUES (
        '22222222-2222-4222-8222-222222222222',
        'ORDER',
        'SEED-ORDER-DEMO-ACTIVE-001',
        TRUE,
        'Seeded active order for AC4 archive-block demo',
        'SEED-EVENT-ACTIVE-001'
    ) ON CONFLICT (
        product_id,
        reference_type,
        reference_id
    ) DO
UPDATE
SET
    is_active = TRUE,
    released_at = NULL,
    reason = EXCLUDED.reason,
    source_event_id = EXCLUDED.source_event_id,
    updated_at = NOW();