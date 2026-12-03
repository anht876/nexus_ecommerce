#!/usr/bin/env node
'use strict';

const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const dotenv = require('dotenv');
const path = require('node:path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const DEMO_PRODUCT_NAMES = [
  'iPhone 15 Pro Max 512GB',
  'MacBook Air 15 M3',
  'Sony Alpha A7 IV Camera',
  'Nike Air Max 90',
  'Dyson V15 Detect Cordless Vacuum',
  'Nespresso Vertuo Next',
  'Apple iPad Pro 12.9 M2',
  'Dell XPS 15 9530',
];
const DEMO_BUYER_EMAIL = 'demo.buyer01@nexus.local';
const DEMO_ADDRESS = {
  recipientName: 'Demo Buyer',
  fullName: 'Demo Buyer',
  phone: '0900000000',
  addressLine1: 'Nexus Demo Address',
  addressLine: 'Nexus Demo Address',
  ward: 'Ben Nghe',
  district: 'District 1',
  city: 'Ho Chi Minh City',
};

const ORDER_DEFINITIONS = [
  {
    suffix: '000012',
    backendStatus: 'PAID',
    paymentStatus: 'PAID',
    paymentMethod: 'PAYOS',
    paymentState: 'SUCCEEDED',
    productName: DEMO_PRODUCT_NAMES[0],
  },
  {
    suffix: '000013',
    backendStatus: 'PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    paymentMethod: 'PAYOS',
    paymentState: 'PENDING',
    productName: DEMO_PRODUCT_NAMES[1],
  },
  {
    suffix: '000014',
    backendStatus: 'PROCESSING',
    paymentStatus: 'PAID',
    paymentMethod: 'PAYOS',
    paymentState: 'SUCCEEDED',
    productName: DEMO_PRODUCT_NAMES[2],
  },
  {
    suffix: '000015',
    backendStatus: 'SHIPPED',
    paymentStatus: 'PAID',
    paymentMethod: 'PAYOS',
    paymentState: 'SUCCEEDED',
    productName: DEMO_PRODUCT_NAMES[3],
  },
  {
    suffix: '000016',
    backendStatus: 'COMPLETED',
    paymentStatus: 'PAID',
    paymentMethod: 'CASH_ON_DELIVERY',
    paymentState: 'SUCCEEDED',
    productName: DEMO_PRODUCT_NAMES[4],
  },
  {
    suffix: '000017',
    backendStatus: 'CANCELLED',
    paymentStatus: 'UNPAID',
    paymentMethod: 'PAYOS',
    paymentState: 'CANCELLED',
    productName: DEMO_PRODUCT_NAMES[5],
  },
  {
    suffix: '000018',
    backendStatus: 'PARTIALLY_REFUNDED',
    paymentStatus: 'PARTIALLY_REFUNDED',
    paymentMethod: 'PAYOS',
    paymentState: 'PARTIALLY_REFUNDED',
    refundState: 'PENDING',
    productName: DEMO_PRODUCT_NAMES[6],
  },
  {
    suffix: '000019',
    backendStatus: 'REFUNDED',
    paymentStatus: 'REFUNDED',
    paymentMethod: 'PAYOS',
    paymentState: 'REFUNDED',
    refundState: 'SUCCEEDED',
    productName: DEMO_PRODUCT_NAMES[7],
  },
];

const HISTORY_PATHS = {
  PENDING_PAYMENT: ['PENDING_PAYMENT'],
  PAID: ['PENDING_PAYMENT', 'PAID'],
  PROCESSING: ['PENDING_PAYMENT', 'PAID', 'PROCESSING'],
  SHIPPED: ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED'],
  COMPLETED: ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED', 'COMPLETED'],
  CANCELLED: ['PENDING_PAYMENT', 'CANCELLED'],
  PARTIALLY_REFUNDED: ['PENDING_PAYMENT', 'PAID', 'PARTIALLY_REFUNDED'],
  REFUNDED: ['PENDING_PAYMENT', 'PAID', 'REFUNDED'],
};

const HISTORY_REASONS = {
  PENDING_PAYMENT: 'CHECKOUT_CONFIRMED',
  PAID: 'PAYMENT_CONFIRMED',
  PROCESSING: 'ORDER_PROCESSING',
  SHIPPED: 'SHIPMENT_DISPATCHED',
  COMPLETED: 'SHIPMENT_DELIVERED',
  CANCELLED: 'ORDER_CANCELLED',
  PARTIALLY_REFUNDED: 'REFUND_REQUESTED',
  REFUNDED: 'REFUND_COMPLETED',
};

function orderNumber(suffix) {
  return `ORD-DEMO-${suffix}`;
}

function sourceKey(suffix) {
  return `DEMO-DIRECT-${suffix}`;
}

function paymentScope(suffix) {
  return `demo:order:${suffix}`;
}

function paymentKey(suffix) {
  return `DEMO-PAYMENT-${suffix}`;
}

function paymentProviderId(suffix, paymentMethod) {
  return paymentMethod === 'CASH_ON_DELIVERY'
    ? `DEMO-COD-${suffix}`
    : `DEMO-PAYOS-${suffix}`;
}

function invoiceNumber(suffix) {
  return `INV-DEMO-${suffix}`;
}

function refundScope(suffix) {
  return `demo:refund:${suffix}`;
}

function refundKey(suffix) {
  return `DEMO-REFUND-${suffix}`;
}

function json(value) {
  return JSON.stringify(value);
}

async function findDemoBuyer(identityPool) {
  const result = await identityPool.query(
    `SELECT id
     FROM users
     WHERE normalized_email = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [DEMO_BUYER_EMAIL],
  );
  const buyerId = result.rows[0]?.id;
  if (!buyerId) {
    throw new Error(
      `${DEMO_BUYER_EMAIL} was not found. Run identity:seed:demo first.`,
    );
  }
  return buyerId;
}

async function findDemoSkus(catalogPool) {
  const result = await catalogPool.query(
    `SELECT DISTINCT ON (p.name)
       s.id::text AS sku_id, s.sku_code, p.id AS product_id, p.name, s.price,
       COALESCE(primary_image.url, first_image.url) AS image_url
     FROM catalog.product_skus s
     JOIN catalog.products p ON p.id = s.product_id
     LEFT JOIN LATERAL (
       SELECT url
       FROM catalog.product_images
       WHERE product_id = p.id AND is_primary = TRUE
       LIMIT 1
     ) primary_image ON TRUE
     LEFT JOIN LATERAL (
       SELECT url
       FROM catalog.product_images
       WHERE product_id = p.id
       ORDER BY sort_order ASC, created_at ASC
       LIMIT 1
     ) first_image ON TRUE
     WHERE s.sku_code LIKE 'SEED-%'
       AND p.name = ANY($1::text[])
       AND s.is_deleted = FALSE
       AND p.is_deleted = FALSE
     ORDER BY p.name, s.created_at`,
    [DEMO_PRODUCT_NAMES],
  );
  const byName = new Map(
    result.rows.map((sku) => [
      sku.name,
      { ...sku, unitPrice: Math.round(Number(sku.price)) },
    ]),
  );
  for (const name of DEMO_PRODUCT_NAMES) {
    const sku = byName.get(name);
    if (!sku) {
      throw new Error(`${name} was not found. Run catalog:seed:demo first.`);
    }
    if (!Number.isFinite(sku.unitPrice) || sku.unitPrice <= 0) {
      throw new Error(`Catalog demo SKU for ${name} has an invalid price.`);
    }
  }
  return byName;
}

async function findOrCreateOrder(commercePool, buyerId, sku, definition) {
  const source = sourceKey(definition.suffix);
  const number = orderNumber(definition.suffix);
  const existing = await commercePool.query(
    `SELECT id, order_number, buyer_user_id, total_amount
     FROM commerce.orders
     WHERE source_type = 'DIRECT' AND source_key = $1
     LIMIT 1`,
    [source],
  );
  let orderId = existing.rows[0]?.id;
  const created = !orderId;

  if (orderId) {
    const order = existing.rows[0];
    if (
      order.order_number !== number ||
      String(order.buyer_user_id) !== String(buyerId) ||
      Number(order.total_amount) !== sku.unitPrice
    ) {
      throw new Error(
        `Existing demo order ${order.order_number} does not match current demo data.`,
      );
    }
  } else {
    const conflicting = await commercePool.query(
      `SELECT id, source_type, source_key
       FROM commerce.orders
       WHERE order_number = $1
       LIMIT 1`,
      [number],
    );
    if (conflicting.rows[0]) {
      throw new Error(`Order number ${number} belongs to another order.`);
    }

    orderId = randomUUID();
    await commercePool.query(
      `INSERT INTO commerce.orders (
        id, order_number, buyer_user_id, source_type, source_key,
        status, payment_status, payment_method, currency_code,
        address_snapshot, pricing_snapshot,
        subtotal_amount, discount_amount, shipping_amount, tax_amount, total_amount,
        payment_deadline, placed_at, created_at, updated_at
      ) VALUES (
        $1::uuid, $2, $3::uuid, 'DIRECT', $4,
        $5, $6, $7, 'VND',
        $8::jsonb, $9::jsonb,
        $10, 0, 0, 0, $10,
        $11, NOW() - ($12::int * INTERVAL '1 day'),
        NOW() - ($12::int * INTERVAL '1 day'), NOW()
      )`,
      [
        orderId,
        number,
        buyerId,
        source,
        definition.backendStatus,
        definition.paymentStatus,
        definition.paymentMethod,
        json(DEMO_ADDRESS),
        json({
          currency: 'VND',
          subtotal: sku.unitPrice,
          discount: 0,
          shipping: 0,
          tax: 0,
          total: sku.unitPrice,
          buyerNote: 'Demo order for presentation',
        }),
        sku.unitPrice,
        definition.backendStatus === 'PENDING_PAYMENT'
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
          : null,
        Number(definition.suffix) - 12,
      ],
    );
  }

  await commercePool.query(
    `UPDATE commerce.orders
     SET status = $2::varchar,
         payment_status = $3::varchar,
         payment_method = $4::varchar,
         payment_deadline = CASE
           WHEN $2::varchar = 'PENDING_PAYMENT' THEN COALESCE(payment_deadline, NOW() + INTERVAL '7 days')
           ELSE NULL
         END,
         updated_at = NOW()
     WHERE id = $1::uuid`,
    [
      orderId,
      definition.backendStatus,
      definition.paymentStatus,
      definition.paymentMethod,
    ],
  );

  return { orderId, created, orderNumber: number };
}

async function ensurePayment(commercePool, orderId, sku, definition) {
  const suffix = definition.suffix;
  const scope = paymentScope(suffix);
  const key = paymentKey(suffix);
  const provider =
    definition.paymentMethod === 'CASH_ON_DELIVERY' ? 'cod' : 'PAYOS';
  const providerId = paymentProviderId(suffix, definition.paymentMethod);
  const existing = await commercePool.query(
    `SELECT id, order_id, amount
     FROM commerce.payments
     WHERE order_id = $1::uuid AND attempt_number = 1
     LIMIT 1`,
    [orderId],
  );
  let paymentId = existing.rows[0]?.id;

  if (existing.rows[0] && Number(existing.rows[0].amount) !== sku.unitPrice) {
    throw new Error(
      `Existing demo payment for ${suffix} has a different amount.`,
    );
  }

  if (!paymentId) {
    paymentId = randomUUID();
    await commercePool.query(
      `INSERT INTO commerce.payments (
        id, order_id, provider, provider_payment_id, attempt_number, status,
        currency_code, amount, payment_method, idempotency_scope, idempotency_key,
        paid_at
      ) VALUES ($1::uuid, $2::uuid, $3, $4, 1, $5, 'VND', $6, $7, $8, $9, $10)`,
      [
        paymentId,
        orderId,
        provider,
        definition.paymentState === 'PENDING' ||
        definition.paymentState === 'CANCELLED'
          ? null
          : providerId,
        definition.paymentState,
        sku.unitPrice,
        definition.paymentMethod,
        scope,
        key,
        definition.paymentState === 'SUCCEEDED' ||
        definition.paymentState === 'PARTIALLY_REFUNDED' ||
        definition.paymentState === 'REFUNDED'
          ? new Date()
          : null,
      ],
    );
  } else {
    await commercePool.query(
      `UPDATE commerce.payments
       SET provider = $2,
           provider_payment_id = $3,
           status = $4,
           amount = $5,
           payment_method = $6,
           paid_at = $7,
           updated_at = NOW()
       WHERE id = $1::uuid`,
      [
        paymentId,
        provider,
        definition.paymentState === 'PENDING' ||
        definition.paymentState === 'CANCELLED'
          ? null
          : providerId,
        definition.paymentState,
        sku.unitPrice,
        definition.paymentMethod,
        definition.paymentState === 'SUCCEEDED' ||
        definition.paymentState === 'PARTIALLY_REFUNDED' ||
        definition.paymentState === 'REFUNDED'
          ? new Date()
          : null,
      ],
    );
  }

  return paymentId;
}

async function ensureRefund(commercePool, orderId, paymentId, sku, definition) {
  if (!definition.refundState) return;
  const amount =
    definition.refundState === 'SUCCEEDED'
      ? sku.unitPrice
      : Math.max(1, Math.floor(sku.unitPrice / 2));
  const existing = await commercePool.query(
    `SELECT id
     FROM commerce.refunds
     WHERE idempotency_scope = $1 AND idempotency_key = $2
     LIMIT 1`,
    [refundScope(definition.suffix), refundKey(definition.suffix)],
  );
  const completed = definition.refundState === 'SUCCEEDED';
  if (!existing.rows[0]) {
    await commercePool.query(
      `INSERT INTO commerce.refunds (
        id, order_id, payment_id, provider_refund_id, status, currency_code,
        amount, reason_code, reason, idempotency_scope, idempotency_key,
        requested_at, completed_at
      ) VALUES (
        $1::uuid, $2::uuid, $3::uuid, $4, $5, 'VND', $6,
        'DEMO_REFUND', 'Demo refund for presentation', $7, $8, NOW(), $9
      )`,
      [
        randomUUID(),
        orderId,
        paymentId,
        completed ? `DEMO-REFUND-${definition.suffix}` : null,
        definition.refundState,
        amount,
        refundScope(definition.suffix),
        refundKey(definition.suffix),
        completed ? new Date() : null,
      ],
    );
  } else {
    await commercePool.query(
      `UPDATE commerce.refunds
       SET status = $3,
           amount = $4,
           provider_refund_id = $5,
           completed_at = $6,
           updated_at = NOW()
       WHERE id = $1::uuid AND order_id = $2::uuid`,
      [
        existing.rows[0].id,
        orderId,
        definition.refundState,
        amount,
        completed ? `DEMO-REFUND-${definition.suffix}` : null,
        completed ? new Date() : null,
      ],
    );
  }
}

async function ensureInvoice(commercePool, orderId, sku, definition, buyerId) {
  const existing = await commercePool.query(
    `SELECT id, invoice_number, total_amount
     FROM commerce.invoices
     WHERE order_id = $1::uuid
     ORDER BY created_at
     LIMIT 1`,
    [orderId],
  );
  if (existing.rows[0]) {
    if (
      existing.rows[0].invoice_number !== invoiceNumber(definition.suffix) ||
      Number(existing.rows[0].total_amount) !== sku.unitPrice
    ) {
      throw new Error(
        `Existing demo invoice for ${definition.suffix} is inconsistent.`,
      );
    }
    return existing.rows[0].id;
  }

  const invoiceId = randomUUID();
  await commercePool.query(
    `INSERT INTO commerce.invoices (
      id, order_id, invoice_number, status, currency_code,
      billing_snapshot, order_snapshot, total_amount
    ) VALUES ($1::uuid, $2::uuid, $3, 'PENDING', 'VND', $4::jsonb, $5::jsonb, $6)`,
    [
      invoiceId,
      orderId,
      invoiceNumber(definition.suffix),
      json({ buyerId, currency: 'VND' }),
      json({
        orderNumber: orderNumber(definition.suffix),
        total: sku.unitPrice,
      }),
      sku.unitPrice,
    ],
  );
  return invoiceId;
}

async function ensureOrderItem(commercePool, orderId, sku) {
  const existing = await commercePool.query(
    `SELECT id, product_id, sku_id, quantity, unit_price_amount,
            discount_amount, line_total_amount, product_snapshot
     FROM commerce.order_items
     WHERE order_id = $1::uuid
     ORDER BY created_at
     LIMIT 1`,
    [orderId],
  );
  if (existing.rows[0]) {
    const item = existing.rows[0];
    if (
      String(item.product_id) !== String(sku.product_id) ||
      (item.sku_id !== sku.sku_id && item.sku_id !== sku.sku_code) ||
      Number(item.quantity) !== 1 ||
      Number(item.unit_price_amount) !== sku.unitPrice ||
      Number(item.discount_amount) !== 0 ||
      Number(item.line_total_amount) !== sku.unitPrice
    ) {
      throw new Error('Existing demo order item is inconsistent.');
    }
    let snapshot = {};
    if (item.product_snapshot && typeof item.product_snapshot === 'object') {
      snapshot = item.product_snapshot;
    } else if (item.product_snapshot) {
      try {
        snapshot = JSON.parse(item.product_snapshot);
      } catch {
        snapshot = {};
      }
    }
    const expectedSnapshot = {
      imageUrl: sku.image_url,
      thumbnailUrl: sku.image_url,
      sellerName: 'Demo Seller One',
      shopName: 'Demo Seller One',
    };
    if (
      snapshot.imageUrl !== expectedSnapshot.imageUrl ||
      snapshot.thumbnailUrl !== expectedSnapshot.thumbnailUrl ||
      snapshot.sellerName !== expectedSnapshot.sellerName ||
      snapshot.shopName !== expectedSnapshot.shopName
    ) {
      // Demo rows are the only rows this seed repairs. Order item snapshots are
      // immutable in normal application traffic, so use a short transaction and
      // table lock for this explicit, idempotent maintenance path.
      const client = await commercePool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          'ALTER TABLE commerce.order_items DISABLE TRIGGER order_items_immutable',
        );
        await client.query(
          `UPDATE commerce.order_items
           SET product_snapshot = product_snapshot || $2::jsonb
           WHERE id = $1::uuid AND order_id = $3::uuid`,
          [item.id, json(expectedSnapshot), orderId],
        );
        await client.query(
          'ALTER TABLE commerce.order_items ENABLE TRIGGER order_items_immutable',
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }
    return item.id;
  }

  const itemId = randomUUID();
  await commercePool.query(
    `INSERT INTO commerce.order_items (
      id, order_id, product_id, sku_id, product_snapshot, quantity,
      unit_price_amount, discount_amount, line_total_amount
    ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, 1, $6, 0, $6)`,
    [
      itemId,
      orderId,
      sku.product_id,
      sku.sku_id,
      json({
        name: sku.name,
        skuCode: sku.sku_code,
        imageUrl: sku.image_url,
        thumbnailUrl: sku.image_url,
        sellerName: 'Demo Seller One',
        shopName: 'Demo Seller One',
      }),
      sku.unitPrice,
    ],
  );
  return itemId;
}

async function ensureHistory(
  commercePool,
  orderId,
  backendStatus,
  isExistingOrder,
) {
  const path = HISTORY_PATHS[backendStatus];
  if (!path) throw new Error(`Unsupported demo status ${backendStatus}.`);
  if (isExistingOrder && backendStatus === 'PAID') {
    const existingPaid = await commercePool.query(
      `SELECT id
       FROM commerce.order_status_history
       WHERE order_id = $1::uuid AND new_status = 'PAID'
       LIMIT 1`,
      [orderId],
    );
    if (existingPaid.rows[0]) return;
  }

  for (let index = 0; index < path.length; index += 1) {
    const newStatus = path[index];
    const previousStatus = index === 0 ? null : path[index - 1];
    const reasonCode = HISTORY_REASONS[newStatus];
    const existing = await commercePool.query(
      `SELECT id
       FROM commerce.order_status_history
       WHERE order_id = $1::uuid
         AND new_status = $2
         AND reason_code = $3
       LIMIT 1`,
      [orderId, newStatus, reasonCode],
    );
    if (existing.rows[0]) continue;

    await commercePool.query(
      `INSERT INTO commerce.order_status_history (
        id, order_id, previous_status, new_status, reason_code, metadata
      ) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::jsonb)`,
      [
        randomUUID(),
        orderId,
        previousStatus,
        newStatus,
        reasonCode,
        json({ source: 'demo-order-status-seed' }),
      ],
    );
  }
}

async function seedOrders() {
  const commerceUrl = process.env.COMMERCE_DATABASE_URL;
  const identityUrl = process.env.IDENTITY_DATABASE_URL;
  const catalogUrl = process.env.CATALOG_DATABASE_URL;
  if (!commerceUrl || !identityUrl || !catalogUrl) {
    throw new Error(
      'Set COMMERCE_DATABASE_URL, IDENTITY_DATABASE_URL, and CATALOG_DATABASE_URL in the root .env.',
    );
  }

  const commercePool = new Pool({
    connectionString: commerceUrl,
    connectionTimeoutMillis: 7000,
  });
  const identityPool = new Pool({
    connectionString: identityUrl,
    connectionTimeoutMillis: 7000,
  });
  const catalogPool = new Pool({
    connectionString: catalogUrl,
    connectionTimeoutMillis: 7000,
  });

  try {
    const buyerId = await findDemoBuyer(identityPool);
    const skus = await findDemoSkus(catalogPool);
    const seeded = [];

    for (const definition of ORDER_DEFINITIONS) {
      const sku = skus.get(definition.productName);
      const order = await findOrCreateOrder(
        commercePool,
        buyerId,
        sku,
        definition,
      );
      const paymentId = await ensurePayment(
        commercePool,
        order.orderId,
        sku,
        definition,
      );
      await ensureRefund(
        commercePool,
        order.orderId,
        paymentId,
        sku,
        definition,
      );
      await ensureInvoice(
        commercePool,
        order.orderId,
        sku,
        definition,
        buyerId,
      );
      await ensureOrderItem(commercePool, order.orderId, sku);
      await ensureHistory(
        commercePool,
        order.orderId,
        definition.backendStatus,
        !order.created,
      );
      seeded.push(`${order.orderNumber}:${definition.backendStatus}`);
    }

    console.log('SUCCESS: Demo buyer order status matrix seeded.');
    console.log(seeded.join(', '));
  } catch (error) {
    console.error('ERROR SEEDING DEMO ORDERS:', error.message);
    process.exitCode = 1;
  } finally {
    await Promise.all([
      commercePool.end(),
      identityPool.end(),
      catalogPool.end(),
    ]);
  }
}

seedOrders().catch((error) => {
  console.error('ERROR SEEDING DEMO ORDERS:', error.message);
  process.exitCode = 1;
});
