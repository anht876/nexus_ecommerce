CREATE TABLE commerce.wallet_top_up_intents (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES commerce.wallet_accounts(user_id),
  amount BIGINT NOT NULL CHECK (amount > 0),
  currency_code VARCHAR(3) NOT NULL DEFAULT 'VND',
  status VARCHAR(16) NOT NULL CHECK (
    status IN ('CREATING', 'PENDING', 'PAID', 'FAILED')
  ),
  provider VARCHAR(32) NOT NULL,
  provider_payment_id VARCHAR(255),
  payment_url TEXT,
  request_hash CHAR(64) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (user_id, idempotency_key),
  UNIQUE (provider, provider_payment_id)
);

CREATE INDEX idx_wallet_top_up_intents_user
  ON commerce.wallet_top_up_intents(user_id, created_at DESC);
