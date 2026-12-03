-- Fulfillment-local idempotency for Commerce OrderPaid events.
CREATE TABLE IF NOT EXISTS fulfillment.processed_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id UUID NOT NULL,
  consumer_name VARCHAR(128) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, consumer_name)
);
