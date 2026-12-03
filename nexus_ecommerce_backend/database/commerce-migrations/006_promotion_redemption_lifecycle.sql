DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM commerce.promotions
    GROUP BY lower(btrim(code))
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot normalize promotion codes: duplicate codes exist after trimming and case normalization.';
  END IF;
END;
$$;

UPDATE commerce.promotions
SET code = upper(btrim(code))
WHERE code <> upper(btrim(code));

DROP INDEX commerce.promotions_code_case_insensitive_unique;
CREATE UNIQUE INDEX promotions_code_normalized_unique
  ON commerce.promotions (lower(btrim(code)));

ALTER TABLE commerce.promotions
  ADD COLUMN scope VARCHAR(16) NOT NULL DEFAULT 'PLATFORM',
  ADD COLUMN shop_id VARCHAR(128),
  ADD CONSTRAINT promotions_scope_valid CHECK (
    (scope = 'PLATFORM' AND shop_id IS NULL)
    OR (scope = 'SHOP' AND shop_id IS NOT NULL AND length(btrim(shop_id)) > 0)
  ),
  ADD CONSTRAINT promotions_code_normalized CHECK (code = upper(btrim(code)));

ALTER TABLE commerce.checkout_sessions
  ADD COLUMN idempotency_key VARCHAR(255),
  ADD COLUMN request_hash CHAR(64),
  ADD CONSTRAINT checkout_idempotency_pair_consistent CHECK (
    (idempotency_key IS NULL AND request_hash IS NULL)
    OR (
      idempotency_key IS NOT NULL
      AND length(btrim(idempotency_key)) > 0
      AND request_hash ~ '^[a-f0-9]{64}$'
    )
  );

CREATE UNIQUE INDEX checkout_session_buyer_idempotency_unique
  ON commerce.checkout_sessions (buyer_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE commerce.promotion_redemptions
  ALTER COLUMN order_id DROP NOT NULL,
  ADD COLUMN checkout_session_id UUID
    REFERENCES commerce.checkout_sessions(id) ON DELETE RESTRICT,
  ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'COMMITTED',
  ADD COLUMN committed_at TIMESTAMPTZ,
  ADD COLUMN released_at TIMESTAMPTZ;

UPDATE commerce.promotion_redemptions
SET committed_at = redeemed_at;

ALTER TABLE commerce.promotion_redemptions
  ADD CONSTRAINT promotion_redemptions_status_valid CHECK (
    (status = 'RESERVED'
      AND checkout_session_id IS NOT NULL
      AND order_id IS NULL
      AND committed_at IS NULL
      AND released_at IS NULL)
    OR (status = 'COMMITTED'
      AND order_id IS NOT NULL
      AND committed_at IS NOT NULL
      AND released_at IS NULL)
    OR (status = 'RELEASED'
      AND checkout_session_id IS NOT NULL
      AND order_id IS NULL
      AND committed_at IS NULL
      AND released_at IS NOT NULL)
  );

CREATE UNIQUE INDEX promotion_redemptions_checkout_session_unique
  ON commerce.promotion_redemptions (checkout_session_id)
  WHERE checkout_session_id IS NOT NULL;

CREATE INDEX promotion_redemptions_active_usage_idx
  ON commerce.promotion_redemptions (promotion_id, buyer_user_id, status);
