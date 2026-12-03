-- Migration 010: Invoice generation and document storage lifecycle

-- 1. Extend invoice status constraint to support generation lifecycle
ALTER TABLE commerce.invoices
  DROP CONSTRAINT IF EXISTS invoices_status_check;

ALTER TABLE commerce.invoices
  ADD CONSTRAINT invoices_status_check CHECK (
    status IN ('PENDING', 'GENERATING', 'GENERATED', 'FAILED', 'ISSUED', 'VOIDED')
  );

ALTER TABLE commerce.invoices
  ALTER COLUMN status SET DEFAULT 'PENDING';

-- 2. Add document storage reference, generated_at timestamp, and retry tracking
ALTER TABLE commerce.invoices
  ADD COLUMN IF NOT EXISTS storage_reference VARCHAR(512),
  ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS render_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_render_error TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 3. Ensure single active invoice per order
CREATE UNIQUE INDEX IF NOT EXISTS invoices_order_active_unique
  ON commerce.invoices (order_id)
  WHERE status NOT IN ('VOIDED', 'FAILED');

CREATE INDEX IF NOT EXISTS invoices_order_id_idx
  ON commerce.invoices (order_id);

CREATE INDEX IF NOT EXISTS invoices_pending_generation_idx
  ON commerce.invoices (created_at)
  WHERE status IN ('PENDING', 'GENERATING', 'FAILED');
