#!/usr/bin/env node
'use strict';

const { Pool } = require('pg');
const dotenv = require('dotenv');
const path = require('node:path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

function usage() {
  console.error(
    'Usage: node tools/repair-order-snapshots.cjs (--order-id UUID | --order-number NUMBER) [--confirm] [--dry-run]',
  );
  process.exitCode = 2;
}

function parseArgs(argv) {
  const args = { orderId: '', orderNumber: '', confirm: false, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--order-id') args.orderId = argv[++index] ?? '';
    else if (value === '--order-number') args.orderNumber = argv[++index] ?? '';
    else if (value === '--confirm') args.confirm = true;
    else if (value === '--dry-run') args.dryRun = true;
    else if (value === '--help' || value === '-h') usage();
    else throw new Error(`Unknown option: ${value}`);
  }
  if (Boolean(args.orderId) === Boolean(args.orderNumber)) {
    throw new Error('Pass exactly one of --order-id or --order-number.');
  }
  if (!args.dryRun && !args.confirm) {
    throw new Error('Pass --confirm to modify the explicitly selected order.');
  }
  return args;
}

function json(value) {
  return JSON.stringify(value);
}

function parseSnapshot(value) {
  if (value && typeof value === 'object') return { ...value };
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...parsed };
      }
    } catch {
      // Replace malformed legacy snapshot with the validated Catalog fields only.
    }
  }
  return {};
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value ?? ''),
  );
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

async function loadSellerProfile(identityPool, sellerId, cache) {
  if (!isUuid(sellerId)) return { sellerName: '', shopName: '' };
  if (!cache.has(sellerId)) {
    const result = await identityPool.query(
      `SELECT u.full_name AS "fullName", u.deleted_at AS "deletedAt",
              approved.shop_name AS "shopName"
         FROM users u
         LEFT JOIN LATERAL (
           SELECT r.shop_name
             FROM seller_upgrade_requests r
            WHERE r.user_id = u.id AND r.status = 'APPROVED'
            ORDER BY r.reviewed_at DESC NULLS LAST, r.updated_at DESC, r.id DESC
            LIMIT 1
         ) approved ON TRUE
        WHERE u.id = $1::uuid`,
      [sellerId],
    );
    const row = result.rows[0];
    cache.set(
      sellerId,
      row && !row.deletedAt
        ? {
            sellerName: text(row.fullName) || text(row.shopName),
            shopName: text(row.shopName),
          }
        : { sellerName: '', shopName: '' },
    );
  }
  return cache.get(sellerId);
}

async function loadCatalogSnapshot(catalogPool, item) {
  const result = await catalogPool.query(
    `SELECT s.id::text AS "skuId", s.sku_code AS "skuCode",
            p.id::text AS "productId", p.seller_id::text AS "sellerId",
            COALESCE(primary_image.url, first_image.url) AS "imageUrl"
       FROM catalog.product_skus s
       JOIN catalog.products p ON p.id = s.product_id
       LEFT JOIN LATERAL (
         SELECT url
           FROM catalog.product_images
          WHERE product_id = p.id AND is_primary = TRUE
          ORDER BY sort_order ASC, created_at ASC
          LIMIT 1
       ) primary_image ON TRUE
       LEFT JOIN LATERAL (
         SELECT url
           FROM catalog.product_images
          WHERE product_id = p.id
          ORDER BY sort_order ASC, created_at ASC
          LIMIT 1
       ) first_image ON TRUE
      WHERE (s.id::text = $1 OR s.sku_code = $1)
        AND ($2 = '' OR p.id::text = $2)
        AND s.is_deleted = FALSE
        AND p.is_deleted = FALSE
      LIMIT 1`,
    [String(item.sku_id), text(item.product_id)],
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error(`Catalog SKU was not found for order item ${item.id}.`);
  }
  return row;
}

function repairSnapshot(snapshot, catalog, seller) {
  const repaired = { ...snapshot };
  const imageUrl = text(catalog.imageUrl);
  if (imageUrl) {
    repaired.imageUrl = imageUrl;
    repaired.thumbnailUrl = imageUrl;
  }

  if (seller.sellerName) repaired.sellerName = seller.sellerName;
  else if (isUuid(repaired.sellerName)) delete repaired.sellerName;
  if (seller.shopName) repaired.shopName = seller.shopName;
  else if (isUuid(repaired.shopName)) delete repaired.shopName;

  return repaired;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const commerceUrl = process.env.COMMERCE_DATABASE_URL;
  const catalogUrl = process.env.CATALOG_DATABASE_URL;
  const identityUrl = process.env.IDENTITY_DATABASE_URL;
  if (!commerceUrl || !catalogUrl || !identityUrl) {
    throw new Error(
      'Set COMMERCE_DATABASE_URL, CATALOG_DATABASE_URL, and IDENTITY_DATABASE_URL in the root .env.',
    );
  }

  const commercePool = new Pool({ connectionString: commerceUrl, max: 1 });
  const catalogPool = new Pool({ connectionString: catalogUrl, max: 1 });
  const identityPool = new Pool({ connectionString: identityUrl, max: 1 });
  const client = await commercePool.connect();
  const sellerCache = new Map();

  try {
    await client.query('BEGIN');
    const orderResult = await client.query(
      args.orderId
        ? `SELECT id, order_number AS "orderNumber"
             FROM commerce.orders WHERE id = $1::uuid FOR UPDATE`
        : `SELECT id, order_number AS "orderNumber"
             FROM commerce.orders WHERE order_number = $1 FOR UPDATE`,
      [args.orderId || args.orderNumber],
    );
    const order = orderResult.rows[0];
    if (!order) throw new Error('Selected order was not found.');

    const itemsResult = await client.query(
      `SELECT id, sku_id, product_id, product_snapshot
         FROM commerce.order_items
        WHERE order_id = $1::uuid
        ORDER BY created_at, id
        FOR UPDATE`,
      [order.id],
    );
    if (!itemsResult.rowCount) throw new Error('Selected order has no order items.');

    const repairs = [];
    for (const item of itemsResult.rows) {
      const catalog = await loadCatalogSnapshot(catalogPool, item);
      const seller = await loadSellerProfile(identityPool, catalog.sellerId, sellerCache);
      const current = parseSnapshot(item.product_snapshot);
      const repaired = repairSnapshot(current, catalog, seller);
      if (json(current) !== json(repaired)) {
        repairs.push({ id: item.id, snapshot: repaired });
      }
    }

    if (args.dryRun) {
      await client.query('ROLLBACK');
      console.log(
        `DRY RUN: order ${order.orderNumber} has ${repairs.length} repairable item(s).`,
      );
      return;
    }

    await client.query(
      'ALTER TABLE commerce.order_items DISABLE TRIGGER order_items_immutable',
    );
    for (const repair of repairs) {
      const result = await client.query(
        `UPDATE commerce.order_items
            SET product_snapshot = $2::jsonb
          WHERE id = $1::uuid AND order_id = $3::uuid`,
        [repair.id, json(repair.snapshot), order.id],
      );
      if (result.rowCount !== 1) throw new Error(`Order item ${repair.id} was not updated.`);
    }
    await client.query(
      'ALTER TABLE commerce.order_items ENABLE TRIGGER order_items_immutable',
    );
    await client.query('COMMIT');
    console.log(
      `SUCCESS: repaired ${repairs.length} snapshot item(s) for order ${order.orderNumber}.`,
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await Promise.all([commercePool.end(), catalogPool.end(), identityPool.end()]);
  }
}

main().catch((error) => {
  console.error(`ERROR REPAIRING ORDER SNAPSHOTS: ${error.message}`);
  process.exitCode = 1;
});
