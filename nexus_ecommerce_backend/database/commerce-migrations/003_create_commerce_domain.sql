CREATE TABLE commerce.currencies (
  code CHAR(3) PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  minor_unit_digits SMALLINT NOT NULL CHECK (minor_unit_digits BETWEEN 0 AND 4),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE commerce.checkout_sessions (
  id UUID PRIMARY KEY,
  buyer_user_id UUID NOT NULL,
  cart_id UUID REFERENCES commerce.carts(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'ORDER_CREATED', 'EXPIRED', 'CANCELLED')),
  currency_code CHAR(3) NOT NULL DEFAULT 'VND'
    REFERENCES commerce.currencies(code),
  address_snapshot JSONB NOT NULL CHECK (jsonb_typeof(address_snapshot) = 'object'),
  pricing_snapshot JSONB NOT NULL CHECK (jsonb_typeof(pricing_snapshot) = 'object'),
  subtotal_amount BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  shipping_amount BIGINT NOT NULL DEFAULT 0 CHECK (shipping_amount >= 0),
  tax_amount BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount BIGINT NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT checkout_total_matches_components CHECK (
    discount_amount <= subtotal_amount
    AND total_amount = subtotal_amount - discount_amount + shipping_amount + tax_amount
  )
);

CREATE INDEX checkout_sessions_buyer_status_idx
  ON commerce.checkout_sessions (buyer_user_id, status, created_at DESC);

CREATE INDEX checkout_sessions_expiry_idx
  ON commerce.checkout_sessions (expires_at)
  WHERE status = 'OPEN';

CREATE TABLE commerce.orders (
  id UUID PRIMARY KEY,
  order_number VARCHAR(40) NOT NULL UNIQUE,
  buyer_user_id UUID NOT NULL,
  checkout_session_id UUID UNIQUE REFERENCES commerce.checkout_sessions(id) ON DELETE SET NULL,
  source_type VARCHAR(16) NOT NULL CHECK (source_type IN ('DIRECT', 'AUCTION')),
  source_key VARCHAR(128) NOT NULL,
  source_id VARCHAR(128),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING_PAYMENT'
    CHECK (status IN (
      'PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED',
      'COMPLETED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED'
    )),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN (
      'UNPAID', 'PENDING', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED'
    )),
  currency_code CHAR(3) NOT NULL DEFAULT 'VND'
    REFERENCES commerce.currencies(code),
  address_snapshot JSONB NOT NULL CHECK (jsonb_typeof(address_snapshot) = 'object'),
  pricing_snapshot JSONB NOT NULL CHECK (jsonb_typeof(pricing_snapshot) = 'object'),
  subtotal_amount BIGINT NOT NULL CHECK (subtotal_amount >= 0),
  discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  shipping_amount BIGINT NOT NULL DEFAULT 0 CHECK (shipping_amount >= 0),
  tax_amount BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
  payment_deadline TIMESTAMPTZ,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT orders_source_key_unique UNIQUE (source_type, source_key),
  CONSTRAINT orders_source_id_pair_unique UNIQUE (source_type, source_id),
  CONSTRAINT orders_source_id_required CHECK (
    (source_type = 'DIRECT' AND source_id IS NULL)
    OR (source_type = 'AUCTION' AND source_id IS NOT NULL)
  ),
  CONSTRAINT orders_total_matches_components CHECK (
    discount_amount <= subtotal_amount
    AND total_amount = subtotal_amount - discount_amount + shipping_amount + tax_amount
  )
);

CREATE INDEX orders_buyer_created_idx
  ON commerce.orders (buyer_user_id, created_at DESC);

CREATE INDEX orders_status_deadline_idx
  ON commerce.orders (payment_deadline)
  WHERE status = 'PENDING_PAYMENT';

CREATE TABLE commerce.order_items (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES commerce.orders(id) ON DELETE RESTRICT,
  product_id UUID,
  sku_id VARCHAR(255) NOT NULL CHECK (length(trim(sku_id)) > 0),
  product_snapshot JSONB NOT NULL CHECK (jsonb_typeof(product_snapshot) = 'object'),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  unit_price_amount BIGINT NOT NULL CHECK (unit_price_amount >= 0),
  discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total_amount BIGINT NOT NULL CHECK (line_total_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_items_total_matches_components CHECK (
    discount_amount <= quantity::BIGINT * unit_price_amount
    AND line_total_amount = quantity::BIGINT * unit_price_amount - discount_amount
  )
);

CREATE INDEX order_items_order_idx ON commerce.order_items (order_id);
CREATE INDEX order_items_product_idx ON commerce.order_items (product_id) WHERE product_id IS NOT NULL;

CREATE FUNCTION commerce.reject_order_snapshot_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF ROW(
    NEW.buyer_user_id, NEW.source_type, NEW.source_key, NEW.source_id,
      NEW.order_number, NEW.currency_code, NEW.address_snapshot, NEW.pricing_snapshot,
    NEW.subtotal_amount, NEW.discount_amount, NEW.shipping_amount,
    NEW.tax_amount, NEW.total_amount
  ) IS DISTINCT FROM ROW(
    OLD.buyer_user_id, OLD.source_type, OLD.source_key, OLD.source_id,
    OLD.order_number, OLD.currency_code, OLD.address_snapshot, OLD.pricing_snapshot,
    OLD.subtotal_amount, OLD.discount_amount, OLD.shipping_amount,
    OLD.tax_amount, OLD.total_amount
  ) THEN
    RAISE EXCEPTION 'Order snapshots and monetary amounts are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER orders_snapshot_immutable
  BEFORE UPDATE ON commerce.orders
  FOR EACH ROW EXECUTE FUNCTION commerce.reject_order_snapshot_update();

CREATE FUNCTION commerce.reject_order_item_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Order item snapshots are immutable';
END;
$$;

CREATE TRIGGER order_items_immutable
  BEFORE UPDATE OR DELETE ON commerce.order_items
  FOR EACH ROW EXECUTE FUNCTION commerce.reject_order_item_mutation();

CREATE TABLE commerce.idempotency_records (
  id UUID PRIMARY KEY,
  scope VARCHAR(128) NOT NULL CHECK (length(trim(scope)) > 0),
  idempotency_key VARCHAR(255) NOT NULL CHECK (length(trim(idempotency_key)) > 0),
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  state VARCHAR(16) NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (state IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
  response_status SMALLINT CHECK (response_status BETWEEN 100 AND 599),
  response_body JSONB,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT idempotency_scope_key_unique UNIQUE (scope, idempotency_key),
  CONSTRAINT idempotency_completion_response CHECK (
    state <> 'COMPLETED' OR (response_status IS NOT NULL AND response_body IS NOT NULL)
  )
);

CREATE INDEX idempotency_expiry_idx ON commerce.idempotency_records (expires_at);

CREATE TABLE commerce.payments (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES commerce.orders(id) ON DELETE RESTRICT,
  provider VARCHAR(64) NOT NULL,
  provider_payment_id VARCHAR(255),
  attempt_number SMALLINT NOT NULL CHECK (attempt_number >= 1),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'AUTHORIZED', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED')),
  currency_code CHAR(3) NOT NULL REFERENCES commerce.currencies(code),
  amount BIGINT NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(64),
  idempotency_scope VARCHAR(128) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL,
  failure_code VARCHAR(128),
  failure_message TEXT,
  authorized_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payments_order_attempt_unique UNIQUE (order_id, attempt_number),
  CONSTRAINT payments_idempotency_unique UNIQUE (idempotency_scope, idempotency_key)
);

CREATE UNIQUE INDEX payments_provider_payment_unique
  ON commerce.payments (provider, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE INDEX payments_order_status_idx ON commerce.payments (order_id, status, created_at DESC);

CREATE TABLE commerce.provider_events (
  id UUID PRIMARY KEY,
  provider VARCHAR(64) NOT NULL,
  provider_event_id VARCHAR(255) NOT NULL,
  event_type VARCHAR(128) NOT NULL,
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  processing_status VARCHAR(16) NOT NULL DEFAULT 'RECEIVED'
    CHECK (processing_status IN ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  failure_message TEXT,
  CONSTRAINT provider_events_provider_event_unique UNIQUE (provider, provider_event_id)
);

CREATE INDEX provider_events_pending_idx
  ON commerce.provider_events (received_at)
  WHERE processing_status IN ('RECEIVED', 'FAILED');

CREATE TABLE commerce.refunds (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES commerce.orders(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL REFERENCES commerce.payments(id) ON DELETE RESTRICT,
  provider_refund_id VARCHAR(255),
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
  currency_code CHAR(3) NOT NULL REFERENCES commerce.currencies(code),
  amount BIGINT NOT NULL CHECK (amount > 0),
  reason_code VARCHAR(64) NOT NULL,
  reason TEXT,
  idempotency_scope VARCHAR(128) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT refunds_idempotency_unique UNIQUE (idempotency_scope, idempotency_key)
);

CREATE UNIQUE INDEX refunds_provider_refund_unique
  ON commerce.refunds (payment_id, provider_refund_id)
  WHERE provider_refund_id IS NOT NULL;

CREATE INDEX refunds_order_status_idx ON commerce.refunds (order_id, status, created_at DESC);

CREATE TABLE commerce.invoices (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES commerce.orders(id) ON DELETE RESTRICT,
  invoice_number VARCHAR(40) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'ISSUED'
    CHECK (status IN ('ISSUED', 'VOIDED')),
  currency_code CHAR(3) NOT NULL REFERENCES commerce.currencies(code),
  billing_snapshot JSONB NOT NULL CHECK (jsonb_typeof(billing_snapshot) = 'object'),
  order_snapshot JSONB NOT NULL CHECK (jsonb_typeof(order_snapshot) = 'object'),
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX invoices_one_issued_per_order
  ON commerce.invoices (order_id)
  WHERE status = 'ISSUED';

CREATE FUNCTION commerce.reject_invoice_snapshot_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF ROW(
    NEW.order_id, NEW.invoice_number, NEW.currency_code,
    NEW.billing_snapshot, NEW.order_snapshot, NEW.total_amount, NEW.issued_at
  ) IS DISTINCT FROM ROW(
    OLD.order_id, OLD.invoice_number, OLD.currency_code,
    OLD.billing_snapshot, OLD.order_snapshot, OLD.total_amount, OLD.issued_at
  ) THEN
    RAISE EXCEPTION 'Invoice snapshots and monetary amounts are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoices_snapshot_immutable
  BEFORE UPDATE ON commerce.invoices
  FOR EACH ROW EXECUTE FUNCTION commerce.reject_invoice_snapshot_update();

CREATE TABLE commerce.promotions (
  id UUID PRIMARY KEY,
  code VARCHAR(64) NOT NULL,
  description TEXT,
  discount_type VARCHAR(16) NOT NULL CHECK (discount_type IN ('PERCENT', 'FIXED_VND')),
  discount_value INTEGER NOT NULL CHECK (discount_value > 0),
  maximum_discount_amount BIGINT CHECK (maximum_discount_amount > 0),
  minimum_order_amount BIGINT NOT NULL DEFAULT 0 CHECK (minimum_order_amount >= 0),
  usage_limit INTEGER CHECK (usage_limit > 0),
  per_user_limit INTEGER CHECK (per_user_limit > 0),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT promotions_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT promotions_window_valid CHECK (ends_at > starts_at),
  CONSTRAINT promotions_value_valid CHECK (
    (discount_type = 'PERCENT' AND discount_value <= 10000)
    OR discount_type = 'FIXED_VND'
  )
);

CREATE UNIQUE INDEX promotions_code_case_insensitive_unique
  ON commerce.promotions (lower(code));

CREATE INDEX promotions_active_window_idx
  ON commerce.promotions (starts_at, ends_at)
  WHERE status = 'ACTIVE';

CREATE TABLE commerce.promotion_redemptions (
  id UUID PRIMARY KEY,
  promotion_id UUID NOT NULL REFERENCES commerce.promotions(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES commerce.orders(id) ON DELETE RESTRICT,
  buyer_user_id UUID NOT NULL,
  discount_amount BIGINT NOT NULL CHECK (discount_amount > 0),
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT promotion_redemptions_order_unique UNIQUE (order_id)
);

CREATE INDEX promotion_redemptions_user_idx
  ON commerce.promotion_redemptions (promotion_id, buyer_user_id, redeemed_at DESC);

CREATE TABLE commerce.order_status_history (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES commerce.orders(id) ON DELETE RESTRICT,
  previous_status VARCHAR(24),
  new_status VARCHAR(24) NOT NULL,
  reason_code VARCHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX order_status_history_order_idx
  ON commerce.order_status_history (order_id, created_at);

CREATE TABLE commerce.outbox_events (
  id UUID PRIMARY KEY,
  event_type VARCHAR(128) NOT NULL,
  aggregate_type VARCHAR(64) NOT NULL,
  aggregate_id UUID NOT NULL,
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT
);

CREATE INDEX outbox_events_pending_idx
  ON commerce.outbox_events (occurred_at)
  WHERE status IN ('PENDING', 'FAILED');
