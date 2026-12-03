-- Migration: 001_schema
-- Fulfillment service schema. Owner: Fulfillment service team.
--
-- Database: nexus_fulfillment (isolation: no other service may read/write this DB directly)
-- Schema:   fulfillment
--
-- Layout:
--   1. warehouses                 — physical/3PL locations; one default ACTIVE warehouse allowed
--   2. inventory_balances         — per (sku, warehouse); invariant total = available + reserved + unavailable
--   3. inventory_reservations     — one row per (reservation_group, sku); idempotency_key = caller's Idempotency-Key
--   4. inventory_movements        — append-only ledger (trigger blocks UPDATE/DELETE)
--   5. stock_allocations          — links external order/orderItem to specific warehouse
--   6. pick_tasks                 — reserved → picked lifecycle per (order, warehouse)
--   7. shipments                  — carrier-agnostic shipment header
--   8. shipment_events            — deduplicated carrier callbacks (unique carrier_event_id)
--   9. shipping_quotes            — request-hash keyed quote cache with TTL
--  10. outbox_events              — reserved for future Inventory/Shipment events (FUL-05/06/08)
--
-- NEX-FUL-01 acceptance criteria coverage:
--   • All 9 tables required by the ticket exist (+ outbox_events forward-looking).
--   • WH_001 seed lives in 002_seed_default_warehouse.sql (skippable via --migrate-only).
--   • UNIQUE (sku_id, warehouse_id) on inventory_balances.
--   • CHECK constraints enforce total = available + reserved + unavailable, non-negative everywhere.
--   • Indexes cover (reference_type, reference_id), status, expiry and (sku, warehouse).
--   • Health/readiness/Swagger/database owner docs ship with this migration.
--
-- FUL-03 will implement POST /internal/inventory/reservations and DELETE
-- /internal/inventory/reservations/:id per fulfillment-inventory.client.ts.

CREATE SCHEMA IF NOT EXISTS fulfillment;

-- ─── 1. Warehouses ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.warehouses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    code VARCHAR(32) NOT NULL,
    name VARCHAR(200) NOT NULL,
    address TEXT NOT NULL,
    contact_name VARCHAR(200) NULL,
    contact_phone VARCHAR(32) NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (
        status IN ('ACTIVE', 'INACTIVE')
    ),
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT warehouses_code_unique UNIQUE (code),
    CONSTRAINT warehouses_code_uppercase CHECK (
        code = upper(btrim (code))
        AND length(btrim (code)) > 0
    ),
    CONSTRAINT warehouses_name_nonempty CHECK (length(btrim (name)) > 0),
    CONSTRAINT warehouses_address_nonempty CHECK (length(btrim (address)) > 0)
);

-- At most one active default warehouse. FUL-01 relies on this to fail closed
-- when the seed did not run.
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_single_default ON fulfillment.warehouses ((TRUE))
WHERE
    is_default = TRUE
    AND status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS warehouses_status_idx ON fulfillment.warehouses (status)
WHERE
    status = 'ACTIVE';

COMMENT ON
TABLE fulfillment.warehouses IS 'Fulfillment-owned warehouse registry. Default warehouse is configured by seed (WH_001).';

-- ─── 2. Inventory balances ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.inventory_balances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    sku_id VARCHAR(120) NOT NULL,
    warehouse_id UUID NOT NULL REFERENCES fulfillment.warehouses (id) ON DELETE RESTRICT,
    total_qty BIGINT NOT NULL DEFAULT 0 CHECK (total_qty >= 0),
    available_qty BIGINT NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
    reserved_qty BIGINT NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    unavailable_qty BIGINT NOT NULL DEFAULT 0 CHECK (unavailable_qty >= 0),
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT inventory_balances_sku_warehouse_unique UNIQUE (sku_id, warehouse_id),
    CONSTRAINT inventory_balances_qty_sum CHECK (
        total_qty = available_qty + reserved_qty + unavailable_qty
    )
);

CREATE INDEX IF NOT EXISTS inventory_balances_sku_idx ON fulfillment.inventory_balances (sku_id);

CREATE INDEX IF NOT EXISTS inventory_balances_warehouse_idx ON fulfillment.inventory_balances (warehouse_id);

COMMENT ON
TABLE fulfillment.inventory_balances IS 'Authoritative on-hand quantity per (SKU, warehouse). Invariant enforced by DB: total = available + reserved + unavailable.';

COMMENT ON COLUMN fulfillment.inventory_balances.version IS 'Optimistic-lock counter. FUL-02 conditional updates bump this on every mutation.';

-- ─── 3. Inventory reservations ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.inventory_reservations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    reservation_group_id UUID NOT NULL,
    reference_type VARCHAR(32) NOT NULL CHECK (
        reference_type IN (
            'CHECKOUT',
            'AUCTION',
            'ORDER',
            'MANUAL'
        )
    ),
    reference_id VARCHAR(120) NOT NULL,
    sku_id VARCHAR(120) NOT NULL,
    warehouse_id UUID NOT NULL REFERENCES fulfillment.warehouses (id) ON DELETE RESTRICT,
    quantity BIGINT NOT NULL CHECK (quantity > 0),
    status VARCHAR(16) NOT NULL DEFAULT 'RESERVED' CHECK (
        status IN (
            'RESERVED',
            'RELEASED',
            'COMMITTED',
            'EXPIRED'
        )
    ),
    expires_at TIMESTAMPTZ NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    released_at TIMESTAMPTZ NULL,
    committed_at TIMESTAMPTZ NULL,
    CONSTRAINT inventory_reservations_state_timestamps CHECK (
        (
            status = 'RELEASED'
            AND released_at IS NOT NULL
            AND committed_at IS NULL
        )
        OR (
            status = 'COMMITTED'
            AND committed_at IS NOT NULL
            AND released_at IS NULL
        )
        OR (
            status = 'EXPIRED'
            AND released_at IS NOT NULL
            AND committed_at IS NULL
        )
        OR (
            status = 'RESERVED'
            AND released_at IS NULL
            AND committed_at IS NULL
        )
    )
);

-- One row per (group, SKU). Idempotent reserve replays by (idempotency_key, sku_id).
CREATE UNIQUE INDEX IF NOT EXISTS inventory_reservations_group_sku_unique ON fulfillment.inventory_reservations (reservation_group_id, sku_id);

CREATE UNIQUE INDEX IF NOT EXISTS inventory_reservations_idempotency_sku_unique ON fulfillment.inventory_reservations (idempotency_key, sku_id);

CREATE INDEX IF NOT EXISTS inventory_reservations_expiry_idx ON fulfillment.inventory_reservations (expires_at)
WHERE
    status = 'RESERVED';

CREATE INDEX IF NOT EXISTS inventory_reservations_reference_idx ON fulfillment.inventory_reservations (reference_type, reference_id);

CREATE INDEX IF NOT EXISTS inventory_reservations_sku_warehouse_status_idx ON fulfillment.inventory_reservations (sku_id, warehouse_id, status);

COMMENT ON
TABLE fulfillment.inventory_reservations IS 'One row per (reservation_group, SKU). reservation_group_id = the reservationId returned to the caller (e.g. Commerce checkoutSessionId). idempotency_key = the Idempotency-Key header from the caller.';

-- ─── 4. Inventory movements (append-only ledger) ────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.inventory_movements (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id               VARCHAR(120) NOT NULL,
  warehouse_id         UUID NOT NULL REFERENCES fulfillment.warehouses(id) ON DELETE RESTRICT,
  movement_type        VARCHAR(24) NOT NULL
    CHECK (movement_type IN (
      'INTAKE', 'RESERVE', 'RELEASE', 'COMMIT', 'PICK', 'SHIP', 'ADJUSTMENT',
      'RETURN', 'DAMAGE', 'REPAIR', 'WRITE_OFF'
    )),
  quantity             BIGINT NOT NULL CHECK (quantity <> 0),
  before_qty           JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(before_qty) = 'object'),
  after_qty            JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(after_qty)  = 'object'),
  reference_type       VARCHAR(32) NULL
    CHECK (reference_type IS NULL OR reference_type IN ('CHECKOUT', 'AUCTION', 'ORDER', 'MANUAL')),
  reference_id         VARCHAR(120) NULL,
  reservation_group_id UUID NULL,
  reason               TEXT NULL,
  created_by           UUID NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS inventory_movements_sku_warehouse_idx ON fulfillment.inventory_movements (
    sku_id,
    warehouse_id,
    created_at DESC
);

CREATE INDEX IF NOT EXISTS inventory_movements_reference_idx ON fulfillment.inventory_movements (reference_type, reference_id);

CREATE INDEX IF NOT EXISTS inventory_movements_reservation_idx ON fulfillment.inventory_movements (reservation_group_id)
WHERE
    reservation_group_id IS NOT NULL;

CREATE OR REPLACE FUNCTION fulfillment.deny_movement_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'fulfillment.inventory_movements is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS inventory_movements_append_only ON fulfillment.inventory_movements;

CREATE TRIGGER inventory_movements_append_only
  BEFORE UPDATE OR DELETE ON fulfillment.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION fulfillment.deny_movement_mutation();

COMMENT ON
TABLE fulfillment.inventory_movements IS 'Immutable ledger of every inventory movement (append-only trigger blocks UPDATE/DELETE).';

-- ─── 5. Stock allocations ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.stock_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    order_id VARCHAR(120) NOT NULL,
    order_item_ref VARCHAR(120) NOT NULL,
    sku_id VARCHAR(120) NOT NULL,
    warehouse_id UUID NOT NULL REFERENCES fulfillment.warehouses (id) ON DELETE RESTRICT,
    quantity BIGINT NOT NULL CHECK (quantity > 0),
    reservation_group_id UUID NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ALLOCATED' CHECK (
        status IN (
            'ALLOCATED',
            'PICKED',
            'SHIPPED',
            'CANCELLED',
            'RETURNED'
        )
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS stock_allocations_order_item_warehouse_unique ON fulfillment.stock_allocations (
    order_id,
    order_item_ref,
    warehouse_id
);

CREATE INDEX IF NOT EXISTS stock_allocations_order_idx ON fulfillment.stock_allocations (order_id);

CREATE INDEX IF NOT EXISTS stock_allocations_status_idx ON fulfillment.stock_allocations (status);

COMMENT ON
TABLE fulfillment.stock_allocations IS 'Links Commerce order items (external reference — no cross-DB FK) to concrete warehouses.';

-- ─── 6. Pick tasks ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.pick_tasks (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              VARCHAR(120) NOT NULL,
  warehouse_id          UUID NOT NULL REFERENCES fulfillment.warehouses(id) ON DELETE RESTRICT,
  reservation_group_ids UUID[] NOT NULL DEFAULT '{}',
  status                VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'IN_PROGRESS', 'PICKED', 'CANCELLED')),
  picked_at             TIMESTAMPTZ NULL,
  picked_by             UUID NULL,
  notes                 TEXT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pick_tasks_picked_at_consistency CHECK (
    (status = 'PICKED' AND picked_at IS NOT NULL)
    OR (status <> 'PICKED' AND picked_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS pick_tasks_order_idx ON fulfillment.pick_tasks (order_id);

CREATE INDEX IF NOT EXISTS pick_tasks_warehouse_status_idx ON fulfillment.pick_tasks (warehouse_id, status);

-- ─── 7. Shipments ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.shipments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id           VARCHAR(120) NOT NULL,
  warehouse_id       UUID NOT NULL REFERENCES fulfillment.warehouses(id) ON DELETE RESTRICT,
  carrier            VARCHAR(32) NOT NULL,
  service_type       VARCHAR(64) NULL,
  shipping_fee       BIGINT NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  currency_code      CHAR(3) NOT NULL DEFAULT 'VND',
  tracking_number    VARCHAR(120) NULL,
  provider_reference VARCHAR(120) NULL,
  status             VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN (
      'PENDING', 'READY_FOR_PICKUP', 'PICKED_UP', 'IN_TRANSIT',
      'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED'
    )),
  address_snapshot   JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(address_snapshot) = 'object'),
  requested_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shipments_order_idx ON fulfillment.shipments (order_id);

CREATE INDEX IF NOT EXISTS shipments_status_idx ON fulfillment.shipments (status);

CREATE UNIQUE INDEX IF NOT EXISTS shipments_carrier_tracking_unique ON fulfillment.shipments (carrier, tracking_number)
WHERE
    tracking_number IS NOT NULL;

COMMENT ON
TABLE fulfillment.shipments IS 'Carrier-agnostic shipment header. Provider-specific data lives in shipment_events and adapter logs, not in the domain row.';

-- ─── 8. Shipment events ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.shipment_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    shipment_id UUID NOT NULL REFERENCES fulfillment.shipments (id) ON DELETE CASCADE,
    carrier_event_id VARCHAR(255) NULL,
    external_status VARCHAR(120) NULL,
    internal_status VARCHAR(24) NOT NULL CHECK (
        internal_status IN (
            'PENDING',
            'READY_FOR_PICKUP',
            'PICKED_UP',
            'IN_TRANSIT',
            'OUT_FOR_DELIVERY',
            'DELIVERED',
            'FAILED',
            'RETURNED',
            'CANCELLED'
        )
    ),
    occurred_at TIMESTAMPTZ NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload_hash CHAR(64) NULL,
    raw_payload_masked JSONB NULL CHECK (
        raw_payload_masked IS NULL
        OR jsonb_typeof (raw_payload_masked) = 'object'
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shipment_events_carrier_event_unique ON fulfillment.shipment_events (shipment_id, carrier_event_id)
WHERE
    carrier_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS shipment_events_shipment_idx ON fulfillment.shipment_events (shipment_id, occurred_at DESC);

COMMENT ON
TABLE fulfillment.shipment_events IS 'Deduplicated carrier callbacks. FUL-08 dedupes on (shipment_id, carrier_event_id). raw_payload_masked is PII-masked.';

-- ─── 9. Shipping quotes ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS fulfillment.shipping_quotes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  options_json JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(options_json) = 'array'),
  expires_at   TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS shipping_quotes_request_hash_idx ON fulfillment.shipping_quotes (request_hash, expires_at DESC);

CREATE INDEX IF NOT EXISTS shipping_quotes_expiry_idx ON fulfillment.shipping_quotes (expires_at);

COMMENT ON
TABLE fulfillment.shipping_quotes IS 'Request-hash keyed quote cache. FUL-07 revalidates when expires_at < NOW().';

-- ─── 10. Outbox events (reserved for FUL-05 / FUL-06 / FUL-08) ──────────────

CREATE TABLE IF NOT EXISTS fulfillment.outbox_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    event_id VARCHAR(100) NOT NULL UNIQUE,
    aggregate_type VARCHAR(80) NOT NULL,
    aggregate_id VARCHAR(120) NOT NULL,
    event_type VARCHAR(120) NOT NULL,
    payload JSONB NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT NULL
);

CREATE INDEX IF NOT EXISTS outbox_events_unpublished_idx ON fulfillment.outbox_events (occurred_at)
WHERE
    published_at IS NULL;

COMMENT ON
TABLE fulfillment.outbox_events IS 'Reserved for InventoryReservationExpired, InventoryReserved, ShipmentCreated, ShipmentStatusChanged — implemented in FUL-05/06/08.';