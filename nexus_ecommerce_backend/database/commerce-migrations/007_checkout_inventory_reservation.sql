ALTER TABLE commerce.checkout_sessions
  DROP CONSTRAINT checkout_sessions_status_check;

ALTER TABLE commerce.checkout_sessions
  ADD CONSTRAINT checkout_sessions_status_check
    CHECK (status IN ('OPEN', 'RESERVING', 'ORDER_CREATED', 'EXPIRED', 'CANCELLED')),
  ADD COLUMN payment_method VARCHAR(64),
  ADD COLUMN confirmation_hash CHAR(64),
  ADD COLUMN inventory_reservation_id UUID,
  ADD COLUMN inventory_reservation_expires_at TIMESTAMPTZ,
  ADD COLUMN inventory_reservation_status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  ADD CONSTRAINT checkout_confirmation_hash_valid CHECK (
    confirmation_hash IS NULL OR confirmation_hash ~ '^[a-f0-9]{64}$'
  ),
  ADD CONSTRAINT checkout_inventory_reservation_state_valid CHECK (
    (inventory_reservation_status = 'PENDING'
      AND inventory_reservation_id IS NULL
      AND inventory_reservation_expires_at IS NULL)
    OR (inventory_reservation_status = 'RESERVED'
      AND inventory_reservation_id IS NOT NULL
      AND inventory_reservation_expires_at IS NOT NULL)
    OR (inventory_reservation_status = 'RELEASED'
      AND inventory_reservation_id IS NOT NULL)
  ),
  ADD CONSTRAINT checkout_confirmation_snapshot_pair_valid CHECK (
    (payment_method IS NULL AND confirmation_hash IS NULL)
    OR (payment_method IS NOT NULL AND confirmation_hash IS NOT NULL)
  );

CREATE UNIQUE INDEX checkout_inventory_reservation_unique
  ON commerce.checkout_sessions (inventory_reservation_id)
  WHERE inventory_reservation_id IS NOT NULL;
