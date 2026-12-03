#!/usr/bin/env node
'use strict';

const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const ORDER_SOURCE_PREFIX = 'DEMO-DIRECT-';
const ORDER_SUFFIXES = ['000014', '000015', '000016'];
const SHIPMENT_CONFIG = {
  '000014': { status: 'READY_FOR_PICKUP', event: 'READY_FOR_PICKUP' },
  '000015': { status: 'IN_TRANSIT', event: 'IN_TRANSIT' },
  '000016': { status: 'DELIVERED', event: 'DELIVERED' },
};
const ADDRESS = {
  fullName: 'Demo Buyer',
  phone: '0900000000',
  addressLine: 'Nexus Demo Address, District 1, Ho Chi Minh City',
};

function stableUuid(suffix, offset) {
  const value = Number(suffix) + offset;
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}

async function seedFulfillment() {
  const fulfillmentUrl = process.env.FULFILLMENT_DATABASE_URL;
  const catalogUrl = process.env.CATALOG_DATABASE_URL;
  const commerceUrl = process.env.COMMERCE_DATABASE_URL;
  if (!fulfillmentUrl || !catalogUrl || !commerceUrl) {
    throw new Error(
      'Set FULFILLMENT_DATABASE_URL, CATALOG_DATABASE_URL, and COMMERCE_DATABASE_URL in the root .env.',
    );
  }

  const fulfillmentPool = new Pool({
    connectionString: fulfillmentUrl,
    connectionTimeoutMillis: 7000,
  });
  const catalogPool = new Pool({
    connectionString: catalogUrl,
    connectionTimeoutMillis: 7000,
  });
  const commercePool = new Pool({
    connectionString: commerceUrl,
    connectionTimeoutMillis: 7000,
  });

  try {
    const skuResult = await catalogPool.query(
      `SELECT s.id::text AS sku_id, s.sku_code, p.name
       FROM catalog.product_skus s
       JOIN catalog.products p ON p.id = s.product_id
       WHERE s.is_deleted = FALSE AND p.is_deleted = FALSE
       ORDER BY p.name, s.created_at`,
    );
    const orderSku = skuResult.rows.find(
      (sku) => sku.name === 'iPhone 15 Pro Max 512GB',
    );
    if (!orderSku) {
      throw new Error(
        'Catalog SKUs were not found. Run catalog:seed:demo first.',
      );
    }

    await fulfillmentPool.query('BEGIN');
    const warehouseResult = await fulfillmentPool.query(
      `SELECT id FROM fulfillment.warehouses
       WHERE code = 'WH_001' AND status = 'ACTIVE'
       LIMIT 1`,
    );
    const warehouseId = warehouseResult.rows[0]?.id;
    if (!warehouseId) {
      throw new Error(
        'Default fulfillment warehouse was not found. Run fulfillment:setup first.',
      );
    }

    for (const sku of [orderSku]) {
      const values = [20, 17, 3];
      await fulfillmentPool.query(
        `INSERT INTO fulfillment.inventory_balances (
          sku_id, warehouse_id, total_qty, available_qty, reserved_qty, unavailable_qty
        ) VALUES ($1, $2, $3, $4, $5, 0)
        ON CONFLICT (sku_id, warehouse_id) DO UPDATE SET
          total_qty = EXCLUDED.total_qty,
          available_qty = EXCLUDED.available_qty,
          reserved_qty = EXCLUDED.reserved_qty,
          unavailable_qty = EXCLUDED.unavailable_qty,
          updated_at = NOW(),
          version = fulfillment.inventory_balances.version + 1`,
        [sku.sku_id, warehouseId, ...values],
      );
    }

    for (const suffix of ORDER_SUFFIXES) {
      const config = SHIPMENT_CONFIG[suffix];
      const orderResult = await commercePool.query(
        `SELECT o.id::text, i.id::text AS item_id
         FROM commerce.orders o
         JOIN commerce.order_items i ON i.order_id = o.id
         WHERE o.source_type = 'DIRECT' AND o.source_key = $1
         ORDER BY i.created_at
         LIMIT 1`,
        [`${ORDER_SOURCE_PREFIX}${suffix}`],
      );
      const orderId = orderResult.rows[0]?.id;
      const orderItemRef = orderResult.rows[0]?.item_id;
      if (!orderId || !orderItemRef) {
        throw new Error(
          `Demo Commerce order ${suffix} was not found. Run seed:demo:commerce first.`,
        );
      }

      const reservationGroupId = stableUuid(suffix, 300);
      const reservationId = stableUuid(suffix, 301);
      const allocationId = stableUuid(suffix, 302);
      const shipmentId = stableUuid(suffix, 303);
      const eventId = stableUuid(suffix, 304);
      const trackingNumber = `NEXUS-DEMO-${suffix}`;

      await fulfillmentPool.query(
        `INSERT INTO fulfillment.inventory_reservations (
          id, reservation_group_id, reference_type, reference_id, sku_id,
          warehouse_id, quantity, status, expires_at, idempotency_key, committed_at
        ) VALUES ($1, $2, 'ORDER', $3, $4, $5, 1, 'COMMITTED', NOW() + INTERVAL '1 day', $6, NOW())
        ON CONFLICT (id) DO UPDATE SET
          reservation_group_id = EXCLUDED.reservation_group_id,
          reference_id = EXCLUDED.reference_id,
          sku_id = EXCLUDED.sku_id,
          warehouse_id = EXCLUDED.warehouse_id,
          quantity = EXCLUDED.quantity,
          status = EXCLUDED.status,
          expires_at = EXCLUDED.expires_at,
          idempotency_key = EXCLUDED.idempotency_key,
          committed_at = EXCLUDED.committed_at,
          updated_at = NOW()`,
        [
          reservationId,
          reservationGroupId,
          orderId,
          orderSku.sku_id,
          warehouseId,
          `demo:order:${suffix}`,
        ],
      );

      await fulfillmentPool.query(
        `INSERT INTO fulfillment.stock_allocations (
          id, order_id, order_item_ref, sku_id, warehouse_id, quantity,
          reservation_group_id, status
        ) VALUES ($1, $2, $3, $4, $5, 1, $6, 'ALLOCATED')
        ON CONFLICT (order_id, order_item_ref, warehouse_id) DO UPDATE SET
          sku_id = EXCLUDED.sku_id,
          quantity = EXCLUDED.quantity,
          reservation_group_id = EXCLUDED.reservation_group_id,
          status = EXCLUDED.status,
          updated_at = NOW()`,
        [
          allocationId,
          orderId,
          orderItemRef,
          orderSku.sku_id,
          warehouseId,
          reservationGroupId,
        ],
      );

      await fulfillmentPool.query(
        `INSERT INTO fulfillment.shipments (
          id, order_id, warehouse_id, carrier, service_type, shipping_fee,
          currency_code, tracking_number, provider_reference, status, address_snapshot
        ) VALUES ($1, $2, $3, 'NEXUS_LOGISTICS', 'STANDARD', 0, 'VND', $4, $5, $6, $7::jsonb)
        ON CONFLICT (id) DO UPDATE SET
          order_id = EXCLUDED.order_id,
          warehouse_id = EXCLUDED.warehouse_id,
          carrier = EXCLUDED.carrier,
          service_type = EXCLUDED.service_type,
          shipping_fee = EXCLUDED.shipping_fee,
          tracking_number = EXCLUDED.tracking_number,
          provider_reference = EXCLUDED.provider_reference,
          status = EXCLUDED.status,
          address_snapshot = EXCLUDED.address_snapshot,
          updated_at = NOW()`,
        [
          shipmentId,
          orderId,
          warehouseId,
          trackingNumber,
          `DEMO-SHIPMENT-${suffix}`,
          config.status,
          JSON.stringify(ADDRESS),
        ],
      );

      await fulfillmentPool.query(
        `INSERT INTO fulfillment.shipment_events (
          id, shipment_id, carrier_event_id, external_status, internal_status,
          occurred_at, raw_payload_masked
        ) VALUES ($1, $2, $3, $4, $5, NOW(), $6::jsonb)
        ON CONFLICT (id) DO UPDATE SET
          external_status = EXCLUDED.external_status,
          internal_status = EXCLUDED.internal_status,
          raw_payload_masked = EXCLUDED.raw_payload_masked`,
        [
          eventId,
          shipmentId,
          `DEMO-CARRIER-EVENT-${suffix}`,
          config.event === 'DELIVERED'
            ? 'Delivered'
            : config.event === 'IN_TRANSIT'
              ? 'In transit'
              : 'Ready for pickup',
          config.event,
          JSON.stringify({ source: 'demo-order-status-seed', trackingNumber }),
        ],
      );
    }

    await fulfillmentPool.query('COMMIT');
    console.log(
      '[fulfillment:seed] SUCCESS: Seeded demo shipments for processing, shipping, and delivered orders.',
    );
  } catch (error) {
    await fulfillmentPool.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await Promise.all([
      fulfillmentPool.end(),
      catalogPool.end(),
      commercePool.end(),
    ]);
  }
}

seedFulfillment().catch((error) => {
  console.error(`[fulfillment:seed] FAILED: ${error.message}`);
  process.exitCode = 1;
});
