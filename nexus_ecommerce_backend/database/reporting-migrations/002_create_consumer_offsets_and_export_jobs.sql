-- Migration 002: Projection offsets, daily metrics read-model, and report export jobs

-- 1. Projection Offsets for managing consumer progress & atomic checkpoints
CREATE TABLE IF NOT EXISTS reporting.projection_offsets (
  consumer_group VARCHAR(64) NOT NULL,
  topic_or_stream VARCHAR(128) NOT NULL,
  partition_id INTEGER NOT NULL DEFAULT 0,
  last_processed_offset BIGINT NOT NULL DEFAULT 0,
  last_event_id VARCHAR(255),
  last_event_timestamp TIMESTAMPTZ,
  committed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_projection_offsets PRIMARY KEY (consumer_group, topic_or_stream, partition_id)
);

-- Seed default consumer offset row
INSERT INTO reporting.projection_offsets (
  consumer_group, topic_or_stream, partition_id, last_processed_offset, committed_at
)
VALUES ('reporting-projection-consumer', 'domain-events-stream', 0, 0, NOW())
ON CONFLICT (consumer_group, topic_or_stream, partition_id) DO NOTHING;

-- 2. Daily Metrics logical read-model for fast calendar reporting
CREATE TABLE IF NOT EXISTS reporting.daily_metrics (
  metric_date DATE NOT NULL,
  timezone VARCHAR(32) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  dimension_type VARCHAR(64) NOT NULL DEFAULT 'OVERALL',
  dimension_value VARCHAR(255) NOT NULL DEFAULT 'ALL',

  -- Monetary amounts
  gmv_amount BIGINT NOT NULL DEFAULT 0,
  paid_amount BIGINT NOT NULL DEFAULT 0,
  refunded_amount BIGINT NOT NULL DEFAULT 0,
  net_revenue_amount BIGINT NOT NULL DEFAULT 0,

  -- Counts
  order_count INTEGER NOT NULL DEFAULT 0,
  order_status_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  successful_payment_count INTEGER NOT NULL DEFAULT 0,
  failed_payment_count INTEGER NOT NULL DEFAULT 0,
  failed_payment_amount BIGINT NOT NULL DEFAULT 0,
  refund_count INTEGER NOT NULL DEFAULT 0,
  new_users_count INTEGER NOT NULL DEFAULT 0,
  active_users_count INTEGER NOT NULL DEFAULT 0,
  active_products_count INTEGER NOT NULL DEFAULT 0,
  auction_count INTEGER NOT NULL DEFAULT 0,
  bid_count INTEGER NOT NULL DEFAULT 0,
  delivery_count INTEGER NOT NULL DEFAULT 0,

  -- Metadata
  last_projected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version BIGINT NOT NULL DEFAULT 1,
  CONSTRAINT pk_daily_metrics PRIMARY KEY (metric_date, timezone, dimension_type, dimension_value)
);

CREATE INDEX IF NOT EXISTS idx_daily_metrics_lookup
  ON reporting.daily_metrics (metric_date, dimension_type, dimension_value);

-- 3. Report Export Jobs
CREATE TABLE IF NOT EXISTS reporting.report_export_jobs (
  id UUID PRIMARY KEY,
  job_type VARCHAR(64) NOT NULL,
  requested_by VARCHAR(255) NOT NULL DEFAULT 'system',
  parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  file_url TEXT,
  file_format VARCHAR(16) NOT NULL DEFAULT 'CSV'
    CHECK (file_format IN ('CSV', 'JSON')),
  row_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_report_export_jobs_status
  ON reporting.report_export_jobs (status, created_at DESC);
