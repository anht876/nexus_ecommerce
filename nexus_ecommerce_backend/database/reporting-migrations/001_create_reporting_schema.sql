-- Migration 001: Initial reporting schema, processed events, KPI projections and freshness monitoring

CREATE SCHEMA IF NOT EXISTS reporting;

-- Idempotent event store for deduplication & replay protection
CREATE TABLE IF NOT EXISTS reporting.processed_events (
  event_id VARCHAR(255) PRIMARY KEY,
  event_type VARCHAR(128) NOT NULL,
  aggregate_id VARCHAR(255) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_processed_events_type_occurred
  ON reporting.processed_events (event_type, occurred_at);

-- Core KPI projections table across date windows and dimensions
CREATE TABLE IF NOT EXISTS reporting.kpi_projections (
  id UUID PRIMARY KEY,
  date_window VARCHAR(32) NOT NULL,
  timezone VARCHAR(32) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  dimension_type VARCHAR(64) NOT NULL DEFAULT 'OVERALL',
  dimension_value VARCHAR(255) NOT NULL DEFAULT 'ALL',

  -- Monetary metrics (BIGINT whole VND amounts)
  gmv_amount BIGINT NOT NULL DEFAULT 0,
  paid_amount BIGINT NOT NULL DEFAULT 0,
  refunded_amount BIGINT NOT NULL DEFAULT 0,
  net_revenue_amount BIGINT NOT NULL DEFAULT 0,

  -- Order metrics
  order_count INTEGER NOT NULL DEFAULT 0,
  order_status_counts JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Payment & refund metrics
  payment_success_count INTEGER NOT NULL DEFAULT 0,
  payment_failed_count INTEGER NOT NULL DEFAULT 0,
  payment_failed_amount BIGINT NOT NULL DEFAULT 0,
  refund_count INTEGER NOT NULL DEFAULT 0,

  -- User & Product metrics
  new_users_count INTEGER NOT NULL DEFAULT 0,
  active_users_count INTEGER NOT NULL DEFAULT 0,
  active_users_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_products_count INTEGER NOT NULL DEFAULT 0,
  active_products_list JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Auction metrics
  auction_count INTEGER NOT NULL DEFAULT 0,
  bid_count INTEGER NOT NULL DEFAULT 0,
  bid_volume_amount BIGINT NOT NULL DEFAULT 0,
  highest_bid_amount BIGINT NOT NULL DEFAULT 0,

  -- Delivery metrics
  delivery_count INTEGER NOT NULL DEFAULT 0,
  delivery_status_counts JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Freshness metadata
  last_event_id VARCHAR(255),
  last_event_timestamp TIMESTAMPTZ,
  last_projected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version BIGINT NOT NULL DEFAULT 1,

  CONSTRAINT kpi_projections_unique_dimension
    UNIQUE (date_window, timezone, currency, dimension_type, dimension_value)
);

CREATE INDEX IF NOT EXISTS idx_kpi_projections_lookup
  ON reporting.kpi_projections (date_window, dimension_type, dimension_value);

-- Freshness and consistency monitoring status
CREATE TABLE IF NOT EXISTS reporting.freshness_monitoring (
  projection_name VARCHAR(64) PRIMARY KEY,
  last_event_id VARCHAR(255),
  last_event_type VARCHAR(128),
  last_event_timestamp TIMESTAMPTZ,
  last_projected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  events_processed_count BIGINT NOT NULL DEFAULT 0,
  duplicates_detected_count BIGINT NOT NULL DEFAULT 0,
  reversals_processed_count BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'FRESH'
    CHECK (status IN ('FRESH', 'SYNCING', 'STALE', 'DEGRADED'))
);

-- Seed initial freshness tracker row
INSERT INTO reporting.freshness_monitoring (
  projection_name, last_projected_at, status
)
VALUES ('KPI_OVERALL', NOW(), 'FRESH')
ON CONFLICT (projection_name) DO NOTHING;
