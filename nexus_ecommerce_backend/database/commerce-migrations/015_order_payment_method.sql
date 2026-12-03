ALTER TABLE commerce.orders
  ADD COLUMN payment_method VARCHAR(64);

UPDATE commerce.orders o
SET payment_method = CASE
  WHEN o.source_type = 'AUCTION' THEN 'PAYOS'
  WHEN COALESCE(
    (
      SELECT p.payment_method
      FROM commerce.payments p
      WHERE p.order_id = o.id
      ORDER BY p.attempt_number DESC, p.created_at DESC
      LIMIT 1
    ),
    (
      SELECT cs.payment_method
      FROM commerce.checkout_sessions cs
      WHERE cs.id = o.checkout_session_id
    )
  ) IN ('COD', 'CASH_ON_DELIVERY') THEN 'CASH_ON_DELIVERY'
  ELSE 'PAYOS'
END
WHERE o.payment_method IS NULL;

ALTER TABLE commerce.orders
  ALTER COLUMN payment_method SET NOT NULL,
  ADD CONSTRAINT orders_payment_method_check
    CHECK (payment_method IN ('PAYOS', 'CASH_ON_DELIVERY')),
  ADD CONSTRAINT auction_orders_payos_only
    CHECK (source_type <> 'AUCTION' OR payment_method = 'PAYOS');

CREATE OR REPLACE FUNCTION commerce.reject_order_snapshot_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF ROW(
    NEW.buyer_user_id, NEW.source_type, NEW.source_key, NEW.source_id,
    NEW.order_number, NEW.currency_code, NEW.payment_method,
    NEW.address_snapshot, NEW.pricing_snapshot,
    NEW.subtotal_amount, NEW.discount_amount, NEW.shipping_amount,
    NEW.tax_amount, NEW.total_amount
  ) IS DISTINCT FROM ROW(
    OLD.buyer_user_id, OLD.source_type, OLD.source_key, OLD.source_id,
    OLD.order_number, OLD.currency_code, OLD.payment_method,
    OLD.address_snapshot, OLD.pricing_snapshot,
    OLD.subtotal_amount, OLD.discount_amount, OLD.shipping_amount,
    OLD.tax_amount, OLD.total_amount
  ) THEN
    RAISE EXCEPTION 'Order snapshots and monetary amounts are immutable';
  END IF;
  RETURN NEW;
END;
$$;
