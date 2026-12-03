-- Migration 011: Add seller_id to order_items

ALTER TABLE commerce.order_items
  ADD COLUMN IF NOT EXISTS seller_id UUID;

CREATE INDEX IF NOT EXISTS order_items_seller_idx
  ON commerce.order_items (seller_id)
  WHERE seller_id IS NOT NULL;

-- Temporarily disable immutable trigger to backfill existing order items with random UUIDs
ALTER TABLE commerce.order_items DISABLE TRIGGER order_items_immutable;

UPDATE commerce.order_items
SET seller_id = gen_random_uuid()
WHERE seller_id IS NULL;

ALTER TABLE commerce.order_items ENABLE TRIGGER order_items_immutable;
