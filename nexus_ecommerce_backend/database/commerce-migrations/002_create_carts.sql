CREATE TABLE commerce.carts (
  id UUID PRIMARY KEY,
  owner_user_id UUID,
  guest_token_hash CHAR(64),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'CONVERTED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT carts_single_owner CHECK (
    (owner_user_id IS NOT NULL AND guest_token_hash IS NULL)
    OR (owner_user_id IS NULL AND guest_token_hash IS NOT NULL)
    OR (owner_user_id IS NULL AND guest_token_hash IS NULL AND status = 'CONVERTED')
  )
);

CREATE UNIQUE INDEX carts_one_active_cart_per_user
  ON commerce.carts (owner_user_id)
  WHERE owner_user_id IS NOT NULL AND status = 'ACTIVE';

CREATE UNIQUE INDEX carts_one_active_cart_per_guest_token
  ON commerce.carts (guest_token_hash)
  WHERE guest_token_hash IS NOT NULL AND status = 'ACTIVE';

CREATE INDEX carts_expiry_lookup
  ON commerce.carts (expires_at)
  WHERE status = 'ACTIVE';

CREATE TABLE commerce.cart_items (
  id UUID PRIMARY KEY,
  cart_id UUID NOT NULL REFERENCES commerce.carts(id) ON DELETE CASCADE,
  sku_id VARCHAR(255) NOT NULL CHECK (length(trim(sku_id)) > 0),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cart_items_unique_sku UNIQUE (cart_id, sku_id)
);
