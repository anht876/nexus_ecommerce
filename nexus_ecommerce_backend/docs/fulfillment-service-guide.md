# Fulfillment Service — Owner Guide (NEX-FUL-01)

> **Ownership:** Fulfillment owns the `nexus_fulfillment` database and the `fulfillment` schema.
> No other service may read or write this database directly. All cross-service access goes
> through HTTP (`/internal/*` endpoints) or domain events.

## 1. Database isolation

| Concern  | Value                                                                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Database | `nexus_fulfillment`                                                                                                                    |
| Schema   | `fulfillment`                                                                                                                          |
| Owner    | Fulfillment service (`apps/fulfillment-service`)                                                                                       |
| Access   | Fulfillment app only — Commerce/Auction call `POST /internal/inventory/reservations` and `DELETE /internal/inventory/reservations/:id` |

Commerce's `fulfillment-inventory.client.ts` is the only known caller today. Auction will use
the same contract per SRS §3.5.3 (settlement → order + inventory commit).

## 2. Schema layout (FUL-01)

| Table                                | Purpose                              | Invariants enforced in DB                                                                                   |
| ------------------------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `fulfillment.warehouses`             | Physical / 3PL locations             | `code` uppercase + unique; at most one `is_default=TRUE AND status='ACTIVE'`                                |
| `fulfillment.inventory_balances`     | Per-SKU × warehouse on-hand          | `UNIQUE (sku_id, warehouse_id)`; `total_qty = available_qty + reserved_qty + unavailable_qty`; no negatives |
| `fulfillment.inventory_reservations` | One row per (reservation group, SKU) | `UNIQUE (reservation_group_id, sku_id)` and `UNIQUE (idempotency_key, sku_id)`; state-timestamp consistency |
| `fulfillment.inventory_movements`    | Append-only ledger                   | Trigger blocks `UPDATE`/`DELETE`; `quantity <> 0`                                                           |
| `fulfillment.stock_allocations`      | Order → warehouse links              | `UNIQUE (order_id, order_item_ref, warehouse_id)`                                                           |
| `fulfillment.pick_tasks`             | Reserved → picked lifecycle          | `status='PICKED'` implies `picked_at` set                                                                   |
| `fulfillment.shipments`              | Carrier-agnostic shipment header     | `UNIQUE (carrier, tracking_number) WHERE tracking_number IS NOT NULL`                                       |
| `fulfillment.shipment_events`        | Deduped carrier callbacks            | `UNIQUE (shipment_id, carrier_event_id) WHERE carrier_event_id IS NOT NULL`                                 |
| `fulfillment.shipping_quotes`        | Request-hash keyed quote cache       | `request_hash ~ '^[a-f0-9]{64}$'`; `options_json` is array                                                  |
| `fulfillment.outbox_events`          | Reserved for FUL-05/06/08            | `event_id` unique                                                                                           |

## 3. Seed

`database/fulfillment-migrations/002_seed_default_warehouse.sql` seeds `WH_001` as the ACTIVE
default warehouse. Skipped by `npm run fulfillment:migrate` (filename contains `seed`).

**The Fulfillment service fails-closed if the default warehouse is missing.** The
`GET /api/v1/health/ready` endpoint returns HTTP 503 with code
`FULFILLMENT_DEFAULT_WAREHOUSE_MISSING` when no `is_default=TRUE AND status='ACTIVE'` row exists,
and `FULFILLMENT_SCHEMA_MISSING` (HTTP 503) when the `fulfillment.warehouses` table is absent
(42P01 — migrations not applied). Load balancers must not route checkout traffic to a
Fulfillment replica whose readiness is 503.

## 4. Commands

```bash
# Full setup: create DB if missing, apply schema + seed, verify tables and default warehouse
npm run fulfillment:setup

# Schema only: apply migrations, skip seed (warehouse readiness will fail until seed runs)
npm run fulfillment:migrate

# Start in watch mode (runs setup first)
npm run fulfillment:dev

# Build the app
npm run build:fulfillment
```

## 5. Health endpoints

| Endpoint                   | Verifies                                 |
| -------------------------- | ---------------------------------------- |
| `GET /api/v1/health/live`  | Process is serving requests (no DB call) |
| `GET /api/v1/health/ready` | DB reachable + default warehouse present |

Swagger UI is available at `http://localhost:3105/docs` after starting the service.

## 6. Contract for Commerce integration (FUL-03 will implement)

Commerce's `fulfillment-inventory.client.ts` **already calls these endpoints**; FUL-01 only
provisions the schema so FUL-03 can wire the controller without a migration.

```
POST /internal/inventory/reservations
Headers: Authorization: Bearer <service-token>, Idempotency-Key: <checkoutSessionId>
Body:    { reservationId, checkoutSessionId, buyerUserId, ttlMinutes, items: [{ skuId, quantity }] }
Response (201): { data: { reservationId, expiresAt, status: 'RESERVED' } }
Response (409): stock insufficient
```

```
DELETE /internal/inventory/reservations/:id
Headers: Authorization: Bearer <service-token>, Idempotency-Key: release:<reservationId>
Response (200): { data: { released: true } }
Response (404): reservation not found (treated as already released by Commerce)
```

The `reservation_group_id` column in `fulfillment.inventory_reservations` will store the
`reservationId` returned to Commerce. `idempotency_key` stores the `Idempotency-Key` header
value (identical to `checkoutSessionId` today). Both unique indexes are already in place so
FUL-03 only needs the controller + service logic.

## 7. Out of scope for FUL-01

The following tables exist but have **no endpoints yet** — they are provisioned ahead of
FUL-02 through FUL-08 so downstream tasks do not require schema migrations:

- `inventory_balances`, `inventory_movements` → used by **FUL-02** (invariant + ledger)
- `inventory_reservations` → used by **FUL-03** (reserve/release/commit)
- `stock_allocations` → used by **FUL-04** (multi-warehouse allocation)
- `pick_tasks` → used by **FUL-06** (picking)
- `shipments`, `shipment_events` → used by **FUL-08** (carrier callbacks)
- `shipping_quotes` → used by **FUL-07** (carrier adapter)
- `outbox_events` → used by **FUL-05 / FUL-06 / FUL-08** (event emission)

## 8. Migration policy

Migrations live in `database/fulfillment-migrations/` and use the same runner pattern as
Catalog (`tools/setup-catalog.cjs`) and Commerce (`tools/setup-commerce.cjs`):

- Filename `NNN_description.sql` (`NNN` zero-padded, unique per file).
- Advisory lock `734623001` serializes concurrent runs.
- SHA-256 checksum protects applied migrations from being edited or renamed.
- Applied migrations are recorded in `public.fulfillment_schema_migrations`.

Never edit an applied migration. Add a new one and let setup apply it forward.
