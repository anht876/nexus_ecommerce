DO $$
BEGIN
  IF to_regclass('commerce.wallet_accounts') IS NULL
     AND to_regclass('public.wallet_accounts') IS NOT NULL THEN
    ALTER TABLE public.wallet_accounts SET SCHEMA commerce;
  END IF;
  IF to_regclass('commerce.wallet_ledger') IS NULL
     AND to_regclass('public.wallet_ledger') IS NOT NULL THEN
    ALTER TABLE public.wallet_ledger SET SCHEMA commerce;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS commerce.wallet_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES commerce.wallet_accounts(user_id),
  amount BIGINT NOT NULL,
  type VARCHAR(20) NOT NULL CHECK (
    type IN ('TOP_UP', 'DEPOSIT_HOLD', 'DEPOSIT_RELEASE', 'DEPOSIT_CAPTURE')
  ),
  reference_type VARCHAR(50),
  reference_id UUID,
  idempotency_key VARCHAR(100) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_id
  ON commerce.wallet_ledger(user_id);
