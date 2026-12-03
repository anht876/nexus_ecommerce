ALTER TABLE commerce.carts
  ADD COLUMN merged_into_cart_id UUID
    REFERENCES commerce.carts(id) ON DELETE SET NULL,
  ADD CONSTRAINT carts_merge_target_consistent CHECK (
    merged_into_cart_id IS NULL
    OR (status = 'CONVERTED' AND owner_user_id IS NULL AND guest_token_hash IS NOT NULL)
  );
