-- Migration: 001_schema
-- Consolidated Catalog schema. Replaces the original 001-005 + 007-012 + 014.
-- Fresh-database DDL (no ALTER TABLE, no DO blocks). Idempotent.
--
-- Layout:
--   1. Schema
--   2. Core catalog: categories, products, product_skus, product_images
--   3. Audit: product_status_audit
--   4. Event projection: product_active_references, outbox_events,
--                        product_catalog_projection, product_reviews
--   5. Runtime config: catalog_configs (+ 6 policy defaults)
--
-- NEX-CAT-01..04 acceptance criteria covered:
--   CAT-02: category depth CHECK 0..3, UNIQUE slug partial
--   CAT-03: SKU unique, VND price NUMERIC(15,2), weight/dims NUMERIC(10,2),
--           seller_id from JWT, active_references blocks archive
--   CAT-04: catalog_configs drives image policy (max_count, mime, size, host)
--           storage metadata columns (storage_key, mime_type, size_bytes,
--           checksum) — binary payload stays in object storage, never here

CREATE SCHEMA IF NOT EXISTS catalog;

-- ─── 1. Categories ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS catalog.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    name VARCHAR(200) NOT NULL,
    slug VARCHAR(220) NOT NULL,
    description TEXT NULL,
    parent_id UUID NULL REFERENCES catalog.categories (id) ON DELETE RESTRICT,
    depth INTEGER NOT NULL DEFAULT 0 CHECK (
        depth >= 0
        AND depth <= 3
    ),
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_slug_active ON catalog.categories (slug)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_categories_parent ON catalog.categories (parent_id)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_categories_depth ON catalog.categories (depth)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_categories_sort ON catalog.categories (sort_order, name)
WHERE
    is_deleted = FALSE;

-- ─── 2. Products ─────────────────────────────────────────────────────────────
-- seller_id: external Identity user UUID (no cross-DB FK).
-- Always set from JWT sub — never trust from client body.

CREATE TABLE IF NOT EXISTS catalog.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    name VARCHAR(400) NOT NULL,
    slug VARCHAR(440) NOT NULL,
    description TEXT NULL,
    description_html TEXT NULL,
    category_id UUID NULL REFERENCES catalog.categories (id) ON DELETE SET NULL,
    brand VARCHAR(200) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (
        status IN (
            'DRAFT',
            'ACTIVE',
            'INACTIVE',
            'ARCHIVED'
        )
    ),
    seller_id UUID NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_slug_active ON catalog.products (slug)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_products_category ON catalog.products (category_id)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_products_status ON catalog.products (status)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_products_brand ON catalog.products (brand)
WHERE
    is_deleted = FALSE
    AND brand IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_created_at ON catalog.products (created_at DESC)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_products_seller ON catalog.products (seller_id)
WHERE
    is_deleted = FALSE
    AND seller_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_fts ON catalog.products USING GIN (
    to_tsvector (
        'english',
        COALESCE(name, '') || ' ' || COALESCE(brand, '')
    )
)
WHERE
    is_deleted = FALSE;

COMMENT ON COLUMN catalog.products.seller_id IS 'Identity user UUID of the seller. Must come from JWT sub, never from client body. NULL = admin-owned.';

-- ─── 3. Product SKUs ─────────────────────────────────────────────────────────
-- Prices are Decimal; weight/dimensions are Decimal (sub-millimetre precision).
-- Inventory quantities live in Fulfillment — NEVER here.
-- sku_code is trimmed + non-empty (last line of defence against direct SQL writes).

CREATE TABLE IF NOT EXISTS catalog.product_skus (
  id               UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       UUID          NOT NULL REFERENCES catalog.products(id) ON DELETE RESTRICT,
  sku_code         VARCHAR(120)  NOT NULL,
  attributes       JSONB         NOT NULL DEFAULT '{}'::jsonb,
  price            NUMERIC(15,2) NOT NULL CHECK (price >= 0),
  compare_at_price NUMERIC(15,2) NULL CHECK (compare_at_price IS NULL OR compare_at_price >= 0),
  barcode          VARCHAR(50)   NULL,
  weight_grams     NUMERIC(10,2) NULL CHECK (weight_grams IS NULL OR weight_grams >= 0),
  length_mm        NUMERIC(10,2) NULL CHECK (length_mm IS NULL OR length_mm >= 0),
  width_mm         NUMERIC(10,2) NULL CHECK (width_mm IS NULL OR width_mm >= 0),
  height_mm        NUMERIC(10,2) NULL CHECK (height_mm IS NULL OR height_mm >= 0),
  is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
  is_deleted       BOOLEAN       NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT ck_product_skus_code_trimmed
    CHECK (sku_code = btrim(sku_code) AND length(sku_code) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_skus_code_active ON catalog.product_skus (sku_code)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_product_skus_product ON catalog.product_skus (product_id)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_product_skus_attributes ON catalog.product_skus USING GIN (attributes)
WHERE
    is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_product_skus_dimensions ON catalog.product_skus (
    length_mm,
    width_mm,
    height_mm
)
WHERE
    is_deleted = FALSE
    AND length_mm IS NOT NULL;

-- ─── 4. Product images ───────────────────────────────────────────────────────
-- Metadata only. Binary stays in object storage. url OR storage_key must be set.

CREATE TABLE IF NOT EXISTS catalog.product_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    product_id UUID NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
    url VARCHAR(1000) NOT NULL,
    alt_text VARCHAR(400) NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    storage_key VARCHAR(500) NULL,
    mime_type VARCHAR(100) NULL,
    size_bytes BIGINT NULL CHECK (
        size_bytes IS NULL
        OR size_bytes >= 0
    ),
    checksum VARCHAR(64) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_product_images_url_or_storage_key CHECK (
        length(btrim (url)) > 0
        OR length(
            btrim (coalesce(storage_key, ''))
        ) > 0
    )
);

CREATE INDEX IF NOT EXISTS idx_product_images_product ON catalog.product_images (product_id, sort_order ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_images_primary ON catalog.product_images (product_id)
WHERE
    is_primary = TRUE;

CREATE INDEX IF NOT EXISTS idx_product_images_storage_key ON catalog.product_images (storage_key)
WHERE
    storage_key IS NOT NULL;

-- ─── 5. Product status audit (append-only) ───────────────────────────────────

CREATE TABLE IF NOT EXISTS catalog.product_status_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    product_id UUID NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
    old_status VARCHAR(20) NOT NULL,
    new_status VARCHAR(20) NOT NULL,
    changed_by UUID NOT NULL,
    reason TEXT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_status_audit_product ON catalog.product_status_audit (product_id, occurred_at DESC);

COMMENT ON
TABLE catalog.product_status_audit IS 'Immutable log of every product status transition. Append only.';

-- ─── 6. Active references (NEX-CAT-03 AC4) ───────────────────────────────────
-- Catalog-owned projection of active order/auction references per product.
-- Populated by ProductActiveReferencesConsumer from Commerce/Auction events.
-- Read by ProductsService.checkNoActiveOrderReferences() to block archive/delete.

CREATE TABLE IF NOT EXISTS catalog.product_active_references (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    product_id UUID NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
    reference_type VARCHAR(20) NOT NULL CHECK (
        reference_type IN ('ORDER', 'AUCTION')
    ),
    reference_id VARCHAR(120) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    reason VARCHAR(200) NULL,
    source_event_id VARCHAR(160) NULL,
    released_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT product_active_references_unique UNIQUE (
        product_id,
        reference_type,
        reference_id
    )
);

CREATE INDEX IF NOT EXISTS idx_product_active_references_active ON catalog.product_active_references (product_id)
WHERE
    is_active = TRUE;

COMMENT ON
TABLE catalog.product_active_references IS 'Catalog-owned projection of active order/auction references. Populated by event consumer. Never queried cross-service.';

COMMENT ON COLUMN catalog.product_active_references.released_at IS 'NULL = still open. Set when the reference closes (order completed/cancelled, auction settled/cancelled).';

-- ─── 7. Outbox events ────────────────────────────────────────────────────────
-- Transactional outbox for Catalog domain events.

CREATE TABLE IF NOT EXISTS catalog.outbox_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    event_id VARCHAR(100) NOT NULL UNIQUE,
    aggregate_type VARCHAR(80) NOT NULL,
    aggregate_id VARCHAR(120) NOT NULL,
    event_type VARCHAR(120) NOT NULL,
    payload JSONB NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_outbox_unpublished ON catalog.outbox_events (occurred_at)
WHERE
    published_at IS NULL;

-- ─── 8. Catalog projection (read model) ──────────────────────────────────────
-- Rebuild from events. NEVER queried cross-service. sku_id is TEXT (holds UUID).

CREATE TABLE IF NOT EXISTS catalog.product_catalog_projection (
  sku_id            VARCHAR(120)  PRIMARY KEY,
  product_id        UUID          NOT NULL,
  product_name      VARCHAR(400)  NOT NULL,
  product_slug      VARCHAR(440)  NOT NULL,
  category_id       UUID          NULL,
  category_name     VARCHAR(200)  NULL,
  brand             VARCHAR(200)  NULL,
  sku_code          VARCHAR(120)  NOT NULL,
  price             NUMERIC(15,2) NOT NULL,
  attributes        JSONB         NOT NULL DEFAULT '{}'::jsonb,
  primary_image_url VARCHAR(1000) NULL,
  product_status    VARCHAR(20)   NOT NULL DEFAULT 'ACTIVE',
  is_active         BOOLEAN       NOT NULL DEFAULT TRUE,
  projected_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  source_event_id   VARCHAR(160)  NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_projection_product ON catalog.product_catalog_projection (product_id);

CREATE INDEX IF NOT EXISTS idx_catalog_projection_category ON catalog.product_catalog_projection (category_id)
WHERE
    category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_projection_status ON catalog.product_catalog_projection (product_status, is_active);

CREATE INDEX IF NOT EXISTS idx_catalog_projection_attributes ON catalog.product_catalog_projection USING GIN (attributes);

-- ─── 9. Product reviews ──────────────────────────────────────────────────────
-- Verified-purchase reviews. Aggregated separately from seller reputation.

CREATE TABLE IF NOT EXISTS catalog.product_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    product_id UUID NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
    reviewer_user_id UUID NOT NULL,
    order_id VARCHAR(120) NOT NULL,
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    title VARCHAR(200) NULL,
    body TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (
        status IN (
            'PENDING',
            'APPROVED',
            'REJECTED',
            'FLAGGED'
        )
    ),
    moderated_by UUID NULL,
    moderated_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT product_reviews_unique_order UNIQUE (
        product_id,
        reviewer_user_id,
        order_id
    )
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product ON catalog.product_reviews (
    product_id,
    status,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_user ON catalog.product_reviews (reviewer_user_id);

-- ─── 10. Catalog runtime configs (NEX-CAT-04) ────────────────────────────────
-- Catalog-owned. NEVER read Identity.system_configs (SRS §4.1).
-- Defaults seeded here (not in 002_seed) so --migrate-only always has policy.

CREATE TABLE IF NOT EXISTS catalog.catalog_configs (
    config_key VARCHAR(120) PRIMARY KEY,
    config_value JSONB NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    updated_by UUID NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON
TABLE catalog.catalog_configs IS 'Catalog-owned runtime configuration. Do NOT read Identity.system_configs.';

INSERT INTO catalog.catalog_configs (config_key, config_value, description) VALUES
  ('PRODUCT_IMAGE_MAX_COUNT',                       '5'::jsonb,
   'Maximum images per product (NEX-CAT-04 baseline 5)'),
  ('PRODUCT_IMAGE_MAX_SIZE_BYTES',                  '5242880'::jsonb,
   'Per-image file size limit in bytes (5 MiB)'),
  ('PRODUCT_IMAGE_ALLOWED_MIME_TYPES',
   '["image/jpeg","image/png","image/webp","image/avif"]'::jsonb,
   'Allow-list of accepted image MIME types'),
  ('PRODUCT_IMAGE_ALLOW_EXTERNAL_URL',              'false'::jsonb,
   'When false, the URL host must appear in PRODUCT_IMAGE_URL_HOST_ALLOWLIST'),
  ('PRODUCT_IMAGE_URL_HOST_ALLOWLIST',
   '["cdn.nexus.vn","storage.nexus.vn","images.nexus.vn","localhost"]'::jsonb,
   'Allowed URL hosts when external URLs are disabled'),
  ('PRODUCT_IMAGE_REQUIRE_STORAGE_KEY_FOR_MANAGED', 'false'::jsonb,
   'When true, images on a managed-CDN host MUST include a storage_key')
ON CONFLICT (config_key) DO NOTHING;