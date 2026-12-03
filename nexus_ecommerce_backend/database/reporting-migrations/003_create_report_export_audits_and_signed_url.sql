-- Migration 003: Report export audits, storage ref, retry tracking, and signed download URLs

-- 1. Alter report_export_jobs to add storageRef, downloadToken, expiry, and retry columns
ALTER TABLE reporting.report_export_jobs
  ADD COLUMN IF NOT EXISTS storage_ref VARCHAR(512),
  ADD COLUMN IF NOT EXISTS download_token VARCHAR(255),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_retries INTEGER NOT NULL DEFAULT 3;

-- 2. Report Export Audits table for tracking requestor, report type, sanitized filters, and download events
CREATE TABLE IF NOT EXISTS reporting.report_export_audits (
  id UUID PRIMARY KEY,
  export_job_id UUID NOT NULL,
  actor_id VARCHAR(255) NOT NULL,
  actor_email VARCHAR(255),
  action VARCHAR(64) NOT NULL, -- e.g. 'EXPORT_REQUESTED', 'EXPORT_DOWNLOADED'
  report_type VARCHAR(64) NOT NULL,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb, -- Sanitized filter parameters; raw CSV/sensitive data is NEVER logged
  row_count INTEGER NOT NULL DEFAULT 0,
  file_format VARCHAR(16) NOT NULL DEFAULT 'CSV',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_export_audits_actor
  ON reporting.report_export_audits (actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_export_audits_job
  ON reporting.report_export_audits (export_job_id, created_at DESC);
