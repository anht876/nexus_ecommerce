-- Migration 004: Outbox event metadata for reliable publishing
-- Adds columns required by the Catalog outbox publisher worker.
-- Ticket: NEX-CAT-07

ALTER TABLE catalog.outbox_events
ADD COLUMN IF NOT EXISTS event_version SMALLINT NOT NULL DEFAULT 1,
ADD COLUMN IF NOT EXISTS trace_id VARCHAR(64) NULL,
ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ NULL;

ALTER TABLE catalog.outbox_events
DROP CONSTRAINT IF EXISTS catalog_outbox_event_version_positive;

ALTER TABLE catalog.outbox_events
ADD CONSTRAINT catalog_outbox_event_version_positive CHECK (event_version >= 1);

COMMENT ON COLUMN catalog.outbox_events.event_version IS 'Event schema version validated against @nexus/event-bus before enqueue and again at publish time.';

COMMENT ON COLUMN catalog.outbox_events.trace_id IS 'Optional W3C trace id reused in the envelope; falls back to event_id when absent.';

COMMENT ON COLUMN catalog.outbox_events.last_attempt_at IS 'Timestamp of the last publish attempt; drives exponential backoff in OutboxPublisherService.';