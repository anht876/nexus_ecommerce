-- Migration: create wallet_accounts table
CREATE TABLE wallet_accounts (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  available_balance BIGINT NOT NULL DEFAULT 0,
  held_balance BIGINT NOT NULL DEFAULT 0,
  currency_code VARCHAR(3) NOT NULL DEFAULT 'VND',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE INDEX idx_wallet_accounts_user_id ON wallet_accounts(user_id);
