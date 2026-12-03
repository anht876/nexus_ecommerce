ALTER TABLE commerce.cart_items
  ADD COLUMN last_seen_price_amount BIGINT
    CHECK (last_seen_price_amount IS NULL OR last_seen_price_amount >= 0),
  ADD COLUMN last_seen_price_currency CHAR(3)
    REFERENCES commerce.currencies(code),
  ADD COLUMN last_seen_product_snapshot JSONB
    CHECK (
      last_seen_product_snapshot IS NULL
      OR jsonb_typeof(last_seen_product_snapshot) = 'object'
    ),
  ADD COLUMN last_seen_at TIMESTAMPTZ,
  ADD CONSTRAINT cart_item_price_snapshot_consistent CHECK (
    (last_seen_price_amount IS NULL AND last_seen_price_currency IS NULL AND last_seen_at IS NULL)
    OR (last_seen_price_amount IS NOT NULL AND last_seen_price_currency IS NOT NULL AND last_seen_at IS NOT NULL)
  );
