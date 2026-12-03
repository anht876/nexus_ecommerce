CREATE TABLE wallet_ledger (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES wallet_accounts(user_id),
    amount BIGINT NOT NULL,
    type VARCHAR(20) NOT NULL CHECK (type IN ('TOP_UP', 'DEPOSIT_HOLD', 'DEPOSIT_RELEASE', 'DEPOSIT_CAPTURE')),
    reference_type VARCHAR(50),
    reference_id UUID,
    idempotency_key VARCHAR(100) UNIQUE,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_wallet_ledger_user_id ON wallet_ledger(user_id);
