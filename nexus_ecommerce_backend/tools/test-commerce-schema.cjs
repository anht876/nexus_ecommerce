#!/usr/bin/env node
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

function getTestDatabaseUrl(baseUrl, databaseName) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('COMMERCE_DATABASE_URL is not a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('COMMERCE_DATABASE_URL must use the postgres or postgresql protocol.');
  }
  parsed.pathname = `/${databaseName}`;
  parsed.searchParams.delete('schema');
  return parsed;
}

async function assertSchema(connectionString) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 7000, max: 4 });
  try {
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'commerce' AND table_type = 'BASE TABLE'`,
    );
    const tableNames = new Set(tables.rows.map((row) => row.table_name));
    const expectedTables = [
      'carts', 'cart_items', 'currencies', 'checkout_sessions', 'orders',
      'order_items', 'idempotency_records', 'payments', 'provider_events',
      'refunds', 'invoices', 'promotions', 'promotion_redemptions',
      'order_status_history', 'outbox_events',
    ];
    for (const table of expectedTables) assert.ok(tableNames.has(table), `Missing commerce.${table}`);

    const checkoutColumns = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'commerce' AND table_name = 'checkout_sessions'
         AND column_name IN (
           'payment_method', 'confirmation_hash', 'inventory_reservation_id',
           'inventory_reservation_expires_at', 'inventory_reservation_status'
         )`,
    );
    assert.equal(checkoutColumns.rowCount, 5, 'Checkout confirmation and inventory reservation snapshots must exist.');

    const currency = await pool.query(
      `SELECT code, minor_unit_digits FROM commerce.currencies WHERE code = 'VND'`,
    );
    assert.deepEqual(currency.rows, [{ code: 'VND', minor_unit_digits: 0 }]);

    const moneyTypes = await pool.query(
      `SELECT table_name, column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = 'commerce'
         AND column_name IN ('amount', 'total_amount', 'subtotal_amount', 'discount_amount', 'shipping_amount', 'tax_amount', 'unit_price_amount', 'line_total_amount', 'last_seen_price_amount')
         AND data_type <> 'bigint'`,
    );
    assert.equal(moneyTypes.rowCount, 0, 'Commerce money columns must use integer VND amounts.');

    const cartUserId = randomUUID();
    const userCartId = randomUUID();
    await pool.query(
      `INSERT INTO commerce.carts (id, owner_user_id, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
      [userCartId, cartUserId],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO commerce.carts (id, owner_user_id, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
        [randomUUID(), cartUserId],
      ),
      /duplicate key/i,
      'A user must not have multiple active carts.',
    );

    const guestCartId = randomUUID();
    const guestTokenHash = 'a'.repeat(64);
    await pool.query(
      `INSERT INTO commerce.carts (id, guest_token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
      [guestCartId, guestTokenHash],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO commerce.carts (id, guest_token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '7 days')`,
        [randomUUID(), guestTokenHash],
      ),
      /duplicate key/i,
      'A guest token must not own multiple active carts.',
    );
    const priceSnapshot = await pool.query(
      `INSERT INTO commerce.cart_items (
         id, cart_id, sku_id, quantity, last_seen_price_amount,
         last_seen_price_currency, last_seen_product_snapshot, last_seen_at
       ) VALUES ($1, $2, 'test-sku', 1, '9007199254740993', 'VND', '{"name":"Test"}', NOW())
       RETURNING last_seen_price_amount`,
      [randomUUID(), guestCartId],
    );
    assert.equal(priceSnapshot.rows[0].last_seen_price_amount, '9007199254740993');

    const uniqueIndexes = await pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'commerce'
         AND indexname IN (
           'orders_order_number_key',
           'orders_source_key_unique',
           'orders_source_id_pair_unique',
           'idempotency_scope_key_unique',
           'provider_events_provider_event_unique',
           'payments_provider_payment_unique',
           'promotions_code_normalized_unique',
           'checkout_session_buyer_idempotency_unique',
           'promotion_redemptions_checkout_session_unique',
           'checkout_inventory_reservation_unique'
         )`,
    );
    const indexNames = new Set(uniqueIndexes.rows.map((row) => row.indexname));
    for (const indexName of [
      'orders_order_number_key',
      'orders_source_key_unique',
      'orders_source_id_pair_unique',
      'idempotency_scope_key_unique',
      'provider_events_provider_event_unique',
      'payments_provider_payment_unique',
      'promotions_code_normalized_unique',
      'checkout_session_buyer_idempotency_unique',
      'promotion_redemptions_checkout_session_unique',
      'checkout_inventory_reservation_unique',
    ]) {
      assert.ok(indexNames.has(indexName), `Missing expected unique index ${indexName}`);
    }

    const promotionId = randomUUID();
    await pool.query(
      `INSERT INTO commerce.promotions (
         id, code, discount_type, discount_value, starts_at, ends_at,
         status, scope, shop_id
       ) VALUES (
         $1, 'NEB-COM-TEST', 'PERCENT', 1000,
         NOW() - INTERVAL '1 minute', NOW() + INTERVAL '1 hour',
         'ACTIVE', 'SHOP', 'shop-test'
       )`,
      [promotionId],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO commerce.promotions (
           id, code, discount_type, discount_value, starts_at, ends_at, status
         ) VALUES (
           $1, 'NEB-COM-TEST', 'PERCENT', 1000,
           NOW() - INTERVAL '1 minute', NOW() + INTERVAL '1 hour', 'ACTIVE'
         )`,
        [randomUUID()],
      ),
      /duplicate key/i,
      'Promotion codes must remain unique after trimming and case normalization.',
    );
    const checkoutSessionId = randomUUID();
    await pool.query(
      `INSERT INTO commerce.checkout_sessions (
         id, buyer_user_id, cart_id, currency_code, address_snapshot,
         pricing_snapshot, subtotal_amount, total_amount, expires_at,
         idempotency_key, request_hash
       ) VALUES (
         $1, $2, $3, 'VND', '{}', '{}', 10000, 10000,
         NOW() + INTERVAL '15 minutes', 'schema-test-key', repeat('a', 64)
       )`,
      [checkoutSessionId, cartUserId, userCartId],
    );
    await pool.query(
      `INSERT INTO commerce.promotion_redemptions (
         id, promotion_id, checkout_session_id, buyer_user_id,
         discount_amount, status
       ) VALUES ($1, $2, $3, $4, 1000, 'RESERVED')`,
      [randomUUID(), promotionId, checkoutSessionId, cartUserId],
    );
    await pool.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'RELEASED', released_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [checkoutSessionId],
    );
    const releasedRows = await pool.query(
      `SELECT status FROM commerce.promotion_redemptions
       WHERE checkout_session_id = $1`,
      [checkoutSessionId],
    );
    assert.equal(releasedRows.rows[0].status, 'RELEASED', 'A cancelled reservation must be releasable.');

    async function assertConcurrentLimit(limitColumn, buyerIds) {
      const concurrentPromotionId = randomUUID();
      await pool.query(
        `INSERT INTO commerce.promotions (
           id, code, discount_type, discount_value, usage_limit,
           per_user_limit, starts_at, ends_at, status
         ) VALUES (
           $1, $2, 'FIXED_VND', 1000, $3, $4,
           NOW() - INTERVAL '1 minute', NOW() + INTERVAL '1 hour', 'ACTIVE'
         )`,
        [
          concurrentPromotionId,
          `CONCURRENT-${limitColumn}-${randomUUID().toUpperCase()}`,
          limitColumn === 'GLOBAL' ? 1 : null,
          limitColumn === 'USER' ? 1 : null,
        ],
      );
      async function reserve(buyerUserId) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const promotions = await client.query(
            `SELECT id, usage_limit, per_user_limit FROM commerce.promotions
             WHERE id = $1 FOR UPDATE`,
            [concurrentPromotionId],
          );
          const count = await client.query(
            `SELECT
               COUNT(*) FILTER (
                 WHERE r.status = 'COMMITTED'
                   OR (r.status = 'RESERVED' AND cs.expires_at > NOW())
               )::text AS total,
               COUNT(*) FILTER (
                 WHERE r.buyer_user_id = $2
                   AND (r.status = 'COMMITTED'
                     OR (r.status = 'RESERVED' AND cs.expires_at > NOW()))
               )::text AS per_user
             FROM commerce.promotion_redemptions r
             LEFT JOIN commerce.checkout_sessions cs ON cs.id = r.checkout_session_id
             WHERE r.promotion_id = $1`,
            [concurrentPromotionId, buyerUserId],
          );
          const promo = promotions.rows[0];
          if (
            (promo.usage_limit !== null && BigInt(count.rows[0].total) >= BigInt(promo.usage_limit)) ||
            (promo.per_user_limit !== null && BigInt(count.rows[0].per_user) >= BigInt(promo.per_user_limit))
          ) {
            await client.query('COMMIT');
            return false;
          }
          const newCheckoutId = randomUUID();
          await client.query(
            `INSERT INTO commerce.checkout_sessions (
               id, buyer_user_id, currency_code, address_snapshot, pricing_snapshot,
               subtotal_amount, discount_amount, total_amount, expires_at
             ) VALUES ($1, $2, 'VND', '{}', '{}', 10000, 1000, 9000, NOW() + INTERVAL '15 minutes')`,
            [newCheckoutId, buyerUserId],
          );
          await client.query(
            `INSERT INTO commerce.promotion_redemptions (
               id, promotion_id, checkout_session_id, buyer_user_id, discount_amount, status
             ) VALUES ($1, $2, $3, $4, 1000, 'RESERVED')`,
            [randomUUID(), concurrentPromotionId, newCheckoutId, buyerUserId],
          );
          await client.query('COMMIT');
          return true;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      }
      const results = await Promise.all(buyerIds.map((buyerId) => reserve(buyerId)));
      assert.equal(results.filter(Boolean).length, 1, `${limitColumn} promotion limit must not be oversubscribed concurrently.`);
    }

    await assertConcurrentLimit('GLOBAL', [randomUUID(), randomUUID()]);
    const perUser = randomUUID();
    await assertConcurrentLimit('USER', [perUser, perUser]);

    const orderRows = await pool.query(
      `INSERT INTO commerce.orders (
         id, order_number, buyer_user_id, source_type, source_key,
         address_snapshot, pricing_snapshot, subtotal_amount, total_amount
       ) VALUES (
         $1, 'TEST-NEB47-ORDER', $2, 'DIRECT', 'test-checkout-1',
         '{"recipient":"Test"}', '{"currency":"VND"}', 10000, 10000
       )`,
      [randomUUID(), randomUUID()],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO commerce.orders (
           id, order_number, buyer_user_id, source_type, source_key,
           address_snapshot, pricing_snapshot, subtotal_amount, total_amount
         ) VALUES (
           $1, 'TEST-NEB47-ORDER-2', $2, 'DIRECT', 'test-checkout-1',
           '{"recipient":"Test"}', '{"currency":"VND"}', 10000, 10000
         )`,
        [randomUUID(), randomUUID()],
      ),
      /duplicate key/i,
      'Duplicate source key must be rejected.',
    );
    await assert.rejects(
      pool.query(
        `UPDATE commerce.orders
         SET address_snapshot = '{"recipient":"Changed"}'
         WHERE order_number = 'TEST-NEB47-ORDER'`,
      ),
      /snapshots and monetary amounts are immutable/i,
      'Order address snapshots must be immutable.',
    );
    assert.equal(orderRows.rowCount, 1);

    await pool.query(
      `INSERT INTO commerce.provider_events (
         id, provider, provider_event_id, event_type, payload
       ) VALUES ($1, 'test-provider', 'test-event-1', 'payment.succeeded', '{}')`,
      [randomUUID()],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO commerce.provider_events (
           id, provider, provider_event_id, event_type, payload
         ) VALUES ($1, 'test-provider', 'test-event-1', 'payment.succeeded', '{}')`,
        [randomUUID()],
      ),
      /duplicate key/i,
      'Duplicate provider event IDs must be rejected.',
    );
  } finally {
    await pool.end();
  }
}

async function main() {
  const baseUrl = process.env.COMMERCE_DATABASE_URL;
  if (!baseUrl || baseUrl.includes('<your-password>')) {
    throw new Error('Set COMMERCE_DATABASE_URL to a PostgreSQL server where the current user can create and drop databases.');
  }

  const databaseName = `nexus_commerce_schema_test_${randomUUID().replaceAll('-', '')}`;
  if (!/^[a-z][a-z0-9_]+$/.test(databaseName)) throw new Error('Generated unsafe test database name.');
  const testUrl = getTestDatabaseUrl(baseUrl, databaseName);
  const adminUrl = getTestDatabaseUrl(baseUrl, 'postgres');
  const adminPool = new Pool({ connectionString: adminUrl.toString(), connectionTimeoutMillis: 7000, max: 1 });
  let databaseCreated = false;

  try {
    await adminPool.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    const childEnv = {
      ...process.env,
      COMMERCE_DATABASE_URL: testUrl.toString(),
    };
    execFileSync(process.execPath, [path.join(root, 'tools', 'setup-commerce.cjs'), '--migrate-only'], {
      cwd: root,
      env: childEnv,
      stdio: 'inherit',
    });
    await assertSchema(testUrl.toString());
    console.log('[commerce:schema-test] Fresh database schema and constraints passed.');
  } finally {
    if (databaseCreated) {
      await adminPool.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
        [databaseName],
      );
      await adminPool.query(`DROP DATABASE "${databaseName}"`);
      console.log('[commerce:schema-test] Temporary test database removed.');
    }
    await adminPool.end();
  }
}

main().catch((error) => {
  console.error(`\n[commerce:schema-test] ${error.message || error}`);
  process.exitCode = 1;
});
