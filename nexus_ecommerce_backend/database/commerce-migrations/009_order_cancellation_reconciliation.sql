ALTER TABLE commerce.orders
  DROP CONSTRAINT orders_status_check;

ALTER TABLE commerce.orders
  ADD CONSTRAINT orders_status_check CHECK (status IN (
    'PENDING_PAYMENT', 'CANCELLATION_PENDING', 'PAID', 'PROCESSING',
    'SHIPPED', 'COMPLETED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED'
  ));

ALTER TABLE commerce.refunds
  ADD COLUMN failure_code VARCHAR(128),
  ADD COLUMN reconciliation_required BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE commerce.payment_reconciliations (
  id UUID PRIMARY KEY,
  provider VARCHAR(64) NOT NULL,
  source_type VARCHAR(16) NOT NULL
    CHECK (source_type IN (
      'PAYMENT_EVENT', 'REFUND_EVENT', 'PAYMENT_INTENT', 'REFUND_REQUEST'
    )),
  source_key VARCHAR(255) NOT NULL,
  order_id UUID,
  payment_id UUID,
  refund_id UUID,
  reason_code VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'RESOLVED')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(details) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  CONSTRAINT payment_reconciliation_source_unique
    UNIQUE (provider, source_type, source_key),
  CONSTRAINT payment_reconciliation_resolution_valid CHECK (
    (status = 'OPEN' AND resolved_at IS NULL)
    OR (status = 'RESOLVED' AND resolved_at IS NOT NULL)
  )
);

CREATE INDEX payment_reconciliations_open_idx
  ON commerce.payment_reconciliations (created_at)
  WHERE status = 'OPEN';
