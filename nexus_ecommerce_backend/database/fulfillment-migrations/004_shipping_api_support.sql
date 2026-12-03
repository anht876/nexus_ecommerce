-- Register TypeORM-backed shipping read models. Tables are created by 001_schema.sql.
-- This migration is intentionally idempotent for environments that applied the base schema.

CREATE INDEX IF NOT EXISTS shipments_order_created_idx
  ON fulfillment.shipments (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS shipment_events_shipment_occurred_idx
  ON fulfillment.shipment_events (shipment_id, occurred_at, id);

CREATE INDEX IF NOT EXISTS shipping_quotes_active_request_idx
  ON fulfillment.shipping_quotes (request_hash, expires_at DESC);
