-- Persist shipment request idempotency before carrier side effects.
ALTER TABLE fulfillment.shipments
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS shipments_order_idempotency_unique
  ON fulfillment.shipments (order_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
