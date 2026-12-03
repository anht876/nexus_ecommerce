-- Migration 003: support for /search/products and /discovery/products
-- Ticket: NEX-CAT-05
--
-- Adds columns to the read-model `product_catalog_projection` so that search
-- and discovery never query Auction/Commerce DBs. Future projection consumers
-- populate `popularity_score` (from order lifecycle events) and `auction_ends_at`
-- (from Auction Service events). Until those consumers land, both columns default
-- to 0 / NULL and discovery falls back to `projected_at` ordering.

ALTER TABLE catalog.product_catalog_projection
ADD COLUMN IF NOT EXISTS seller_id UUID NULL,
ADD COLUMN IF NOT EXISTS popularity_score INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS auction_ends_at TIMESTAMPTZ NULL,
ADD COLUMN IF NOT EXISTS last_purchased_at TIMESTAMPTZ NULL;

ALTER TABLE catalog.product_catalog_projection
DROP CONSTRAINT IF EXISTS product_catalog_projection_popularity_nonneg;

ALTER TABLE catalog.product_catalog_projection
ADD CONSTRAINT product_catalog_projection_popularity_nonneg CHECK (popularity_score >= 0);

-- Backfill seller_id for existing rows so `sellerId` filter works immediately.
UPDATE catalog.product_catalog_projection p
SET
    seller_id = pr.seller_id
FROM catalog.products pr
WHERE
    p.product_id = pr.id
    AND p.seller_id IS NULL
    AND pr.seller_id IS NOT NULL;

-- Seed a non-zero popularity for existing projection rows so discovery mode
-- returns a non-empty result before the real event consumer runs.
UPDATE catalog.product_catalog_projection
SET
    popularity_score = 50
WHERE
    popularity_score = 0;

-- Indexes required by the search/discovery read paths.
CREATE INDEX IF NOT EXISTS idx_catalog_projection_active_status ON catalog.product_catalog_projection (product_status, is_active)
WHERE
    is_active = TRUE
    AND product_status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_catalog_projection_price_active ON catalog.product_catalog_projection (price)
WHERE
    is_active = TRUE
    AND product_status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_catalog_projection_category_active ON catalog.product_catalog_projection (category_id)
WHERE
    is_active = TRUE
    AND product_status = 'ACTIVE'
    AND category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_projection_seller_active ON catalog.product_catalog_projection (seller_id)
WHERE
    is_active = TRUE
    AND product_status = 'ACTIVE'
    AND seller_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_projection_popularity ON catalog.product_catalog_projection (
    popularity_score DESC,
    projected_at DESC
)
WHERE
    is_active = TRUE
    AND product_status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_catalog_projection_auction_ends ON catalog.product_catalog_projection (auction_ends_at ASC)
WHERE
    is_active = TRUE
    AND product_status = 'ACTIVE'
    AND auction_ends_at IS NOT NULL;