-- Project Nexus - Identity/User Service schema
-- Run while connected to database nexus_manual_identity (or nexus_identity).
-- This canonical fresh-database script creates Identity schema objects only:
-- tables, indexes, constraints, functions, and triggers. It does not seed roles or demo data.
-- After this file, run tools/seed-identity.cjs; optionally run tools/seed-identity-demo.cjs for local fixtures.
-- Deliberately does NOT use TypeORM synchronize.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(320) NOT NULL,
  normalized_email VARCHAR(320) NOT NULL UNIQUE,
  phone VARCHAR(32) NOT NULL UNIQUE,
  full_name VARCHAR(200) NOT NULL,
  identity_number_ciphertext TEXT NOT NULL,
  identity_number_hash CHAR(64) NOT NULL UNIQUE,
  gender VARCHAR(20) NOT NULL DEFAULT 'UNSPECIFIED'
    CHECK (gender IN ('MALE','FEMALE','OTHER','UNSPECIFIED')),
  address TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  password_hash TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','INACTIVE','SUSPENDED','DELETED')),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until TIMESTAMPTZ NULL,
  last_login_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_users_full_name ON users (full_name);
CREATE INDEX IF NOT EXISTS idx_users_status ON users (status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at DESC);

CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  code VARCHAR(64) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS privileges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  assigned_by UUID NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON user_roles(role_id);

CREATE TABLE IF NOT EXISTS role_privileges (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  privilege_id UUID NOT NULL REFERENCES privileges(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, privilege_id)
);
CREATE INDEX IF NOT EXISTS idx_role_privileges_privilege_id ON role_privileges(privilege_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash CHAR(64) NOT NULL UNIQUE,
  token_family UUID NOT NULL,
  device_info VARCHAR(500) NULL,
  ip_address INET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  active_mode VARCHAR(10) NULL CONSTRAINT ck_auth_sessions_active_mode CHECK (active_mode IS NULL OR active_mode IN ('BUYER','SELLER')),
  revoked_at TIMESTAMPTZ NULL,
  replaced_by_session_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_family ON auth_sessions(token_family);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_active_expiry ON auth_sessions(expires_at) WHERE revoked_at IS NULL;


-- Seller upgrade workflow. A user keeps BUYER after approval and receives SELLER additively.
CREATE TABLE IF NOT EXISTS seller_upgrade_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shop_name VARCHAR(120) NOT NULL CHECK (length(trim(shop_name)) >= 2),
  shop_description VARCHAR(2000) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ NULL,
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision_reason VARCHAR(1000) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status IN ('PENDING','CANCELLED') AND reviewed_at IS NULL AND reviewed_by IS NULL)
      OR (status IN ('APPROVED','REJECTED') AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_seller_upgrade_requests_user_submitted
  ON seller_upgrade_requests(user_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_seller_upgrade_requests_status_submitted
  ON seller_upgrade_requests(status, submitted_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_seller_upgrade_requests_one_pending_per_user
  ON seller_upgrade_requests(user_id) WHERE status='PENDING';

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  requested_ip INET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_username VARCHAR(320) NOT NULL,
  succeeded BOOLEAN NOT NULL,
  ip_address INET NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_username_time ON login_attempts(normalized_username, attempted_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(120) NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- The application treats audit rows as append-only. Block normal UPDATE/DELETE operations.
CREATE OR REPLACE FUNCTION nexus_deny_audit_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION nexus_deny_audit_log_mutation();

-- Transactional outbox: later stages will publish these records to RabbitMQ.
CREATE TABLE IF NOT EXISTS outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id VARCHAR(100) NOT NULL,
  aggregate_type VARCHAR(80) NOT NULL,
  aggregate_id VARCHAR(120) NOT NULL,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON outbox_events(occurred_at) WHERE published_at IS NULL;

CREATE TABLE IF NOT EXISTS system_configs (
  config_key VARCHAR(120) PRIMARY KEY,
  config_value JSONB NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  updated_by UUID NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Reputation projection is owned by the User/Identity domain. Transaction facts are received
-- from Commerce/Auction via events; this service does NOT query their databases directly.
CREATE TABLE IF NOT EXISTS reputation_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_type VARCHAR(20) NOT NULL CHECK (transaction_type IN ('ORDER','AUCTION')),
  transaction_id VARCHAR(120) NOT NULL,
  buyer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  seller_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  outcome VARCHAR(30) NOT NULL,
  completed_at TIMESTAMPTZ NULL,
  source_event_id VARCHAR(160) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(transaction_type, transaction_id),
  CHECK (buyer_user_id <> seller_user_id)
);

CREATE TABLE IF NOT EXISTS user_reputation_summaries (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  score NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (score >= 0 AND score <= 100),
  trust_level VARCHAR(30) NOT NULL DEFAULT 'STANDARD',
  total_transactions INTEGER NOT NULL DEFAULT 0,
  successful_transactions INTEGER NOT NULL DEFAULT 0,
  failed_transactions INTEGER NOT NULL DEFAULT 0,
  successful_auctions INTEGER NOT NULL DEFAULT 0,
  failed_auctions INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- User address book. Historical Commerce order/checkout addresses must be stored as snapshots by Commerce;
-- edits/deletes here do not rewrite existing orders.
CREATE TABLE IF NOT EXISTS user_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label VARCHAR(80) NOT NULL DEFAULT 'Home' CHECK (length(trim(label)) > 0),
  recipient_name VARCHAR(200) NOT NULL CHECK (length(trim(recipient_name)) > 0),
  phone VARCHAR(32) NOT NULL CHECK (length(trim(phone)) > 0),
  address_line1 VARCHAR(300) NOT NULL CHECK (length(trim(address_line1)) > 0),
  address_line2 VARCHAR(300) NULL,
  ward VARCHAR(120) NULL,
  district VARCHAR(120) NULL,
  province VARCHAR(120) NOT NULL CHECK (length(trim(province)) > 0),
  postal_code VARCHAR(24) NULL,
  country_code CHAR(2) NOT NULL DEFAULT 'VN',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_user_addresses_user_created
  ON user_addresses(user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_addresses_one_default_per_user
  ON user_addresses(user_id) WHERE is_default=TRUE AND deleted_at IS NULL;

-- Append-only reputation score/trust snapshots. A trigger records updates from every existing code path,
-- so callers do not need to remember to add a separate history write.
CREATE TABLE IF NOT EXISTS user_reputation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  score_before NUMERIC(5,2) NULL,
  score_after NUMERIC(5,2) NOT NULL,
  score_delta NUMERIC(6,2) NOT NULL DEFAULT 0,
  trust_level_before VARCHAR(30) NULL,
  trust_level_after VARCHAR(30) NOT NULL,
  source_type VARCHAR(50) NOT NULL DEFAULT 'SUMMARY_CHANGE',
  source_id VARCHAR(160) NULL,
  public_reason VARCHAR(300) NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_reputation_history_user_time
  ON user_reputation_history(user_id, occurred_at DESC, id DESC);

CREATE OR REPLACE FUNCTION nexus_capture_reputation_history() RETURNS trigger AS $$
DECLARE
  v_source_type TEXT;
  v_source_id TEXT;
  v_public_reason TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO user_reputation_history(
      user_id, score_before, score_after, score_delta, trust_level_before, trust_level_after,
      source_type, source_id, public_reason, occurred_at
    ) VALUES (
      NEW.user_id, NULL, NEW.score, 0, NULL, NEW.trust_level,
      'INITIAL', NULL, 'Initial reputation snapshot', COALESCE(NEW.updated_at, NOW())
    );
    RETURN NEW;
  END IF;

  IF OLD.score IS DISTINCT FROM NEW.score OR OLD.trust_level IS DISTINCT FROM NEW.trust_level THEN
    v_source_type := COALESCE(NULLIF(current_setting('app.reputation_source_type', TRUE), ''), 'SUMMARY_CHANGE');
    v_source_id := NULLIF(current_setting('app.reputation_source_id', TRUE), '');
    v_public_reason := NULLIF(current_setting('app.reputation_public_reason', TRUE), '');
    INSERT INTO user_reputation_history(
      user_id, score_before, score_after, score_delta, trust_level_before, trust_level_after,
      source_type, source_id, public_reason, occurred_at
    ) VALUES (
      NEW.user_id, OLD.score, NEW.score, ROUND(NEW.score - OLD.score, 2), OLD.trust_level, NEW.trust_level,
      LEFT(v_source_type, 50), LEFT(v_source_id, 160), LEFT(v_public_reason, 300), NOW()
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_user_reputation_history_insert ON user_reputation_summaries;
CREATE TRIGGER trg_user_reputation_history_insert
AFTER INSERT ON user_reputation_summaries
FOR EACH ROW EXECUTE FUNCTION nexus_capture_reputation_history();

DROP TRIGGER IF EXISTS trg_user_reputation_history_update ON user_reputation_summaries;
CREATE TRIGGER trg_user_reputation_history_update
AFTER UPDATE OF score, trust_level ON user_reputation_summaries
FOR EACH ROW EXECUTE FUNCTION nexus_capture_reputation_history();

CREATE OR REPLACE FUNCTION nexus_deny_reputation_history_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'user_reputation_history is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_user_reputation_history_append_only ON user_reputation_history;
CREATE TRIGGER trg_user_reputation_history_append_only BEFORE UPDATE OR DELETE ON user_reputation_history
FOR EACH ROW EXECUTE FUNCTION nexus_deny_reputation_history_mutation();

CREATE TABLE IF NOT EXISTS user_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_type VARCHAR(20) NOT NULL CHECK (transaction_type IN ('ORDER','AUCTION')),
  transaction_id VARCHAR(120) NOT NULL,
  rater_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rated_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment VARCHAR(2000) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','FLAGGED','REMOVED')),
  dispute_id VARCHAR(120) NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(transaction_type, transaction_id, rater_user_id),
  CHECK (rater_user_id <> rated_user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_ratings_rated ON user_ratings(rated_user_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS reputation_penalties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  penalty_type VARCHAR(80) NOT NULL,
  reason TEXT NOT NULL,
  score_delta NUMERIC(5,2) NOT NULL DEFAULT 0,
  restricted_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  restriction_until TIMESTAMPTZ NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED','EXPIRED')),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_penalties_user ON reputation_penalties(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS processed_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id UUID NOT NULL,
  consumer_name VARCHAR(128) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(message_id, consumer_name)
);

CREATE TABLE IF NOT EXISTS auction_payment_timeout_penalties (
  settlement_id UUID PRIMARY KEY,
  penalty_id UUID NOT NULL UNIQUE REFERENCES reputation_penalties(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reputation_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  adjusted_by UUID NOT NULL,
  delta NUMERIC(5,2) NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reputation_adjustments_user ON reputation_adjustments(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reputation_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_dispute_id VARCHAR(120) NOT NULL UNIQUE,
  rating_id UUID NOT NULL REFERENCES user_ratings(id) ON DELETE RESTRICT,
  outcome VARCHAR(30) NULL CHECK (outcome IS NULL OR outcome IN ('UPHELD','REMOVED','ADJUSTED')),
  resolution_note TEXT NULL,
  resolved_by UUID NULL,
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
