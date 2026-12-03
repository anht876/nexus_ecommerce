-- Migration: 002_seed_default_warehouse
-- Skipped by `npm run fulfillment:migrate` (filename contains "seed").
-- Only runs when `npm run fulfillment:setup` runs without --migrate-only.
--
-- Purpose: seed WH_001 as the ACTIVE default warehouse so checkout integration
-- (fulfillment-inventory.client.ts from Commerce) can rely on a resolvable
-- warehouse without a hardcoded assumption. Readiness fails-closed if this row
-- is missing (see apps/fulfillment-service/src/common/health.controller.ts).
--
-- Idempotent (ON CONFLICT DO UPDATE). Safe to re-run.

INSERT INTO
    fulfillment.warehouses (
        code,
        name,
        address,
        contact_name,
        contact_phone,
        status,
        is_default
    )
VALUES (
        'WH_001',
        'Default Nexus Warehouse',
        'Nexus Local Fulfillment, District 1, Ho Chi Minh City, Vietnam',
        'Warehouse Operations',
        '0900000000',
        'ACTIVE',
        TRUE
    ) ON CONFLICT (code) DO
UPDATE
SET
    name = EXCLUDED.name,
    address = EXCLUDED.address,
    contact_name = EXCLUDED.contact_name,
    contact_phone = EXCLUDED.contact_phone,
    status = EXCLUDED.status,
    is_default = EXCLUDED.is_default,
    updated_at = NOW();