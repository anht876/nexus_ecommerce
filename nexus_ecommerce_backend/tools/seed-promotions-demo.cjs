#!/usr/bin/env node
'use strict';

const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const isConfirmedDeploySeed =
  process.env.DEMO_SEED_ORCHESTRATOR === '1' &&
  process.env.DEMO_SEED_CONFIRM === 'I_UNDERSTAND_DEMO_DATA';
if (
  (process.env.NODE_ENV || '').toLowerCase() === 'production' &&
  !isConfirmedDeploySeed
) {
  throw new Error(
    'Refusing promotion demo seed in production without DEMO_SEED_CONFIRM and orchestrator.',
  );
}

const connectionString = process.env.COMMERCE_DATABASE_URL;
if (
  !connectionString ||
  /YOUR_[A-Z0-9_]*PASSWORD|REPLACE_WITH|GENERATE_/i.test(connectionString)
) {
  throw new Error(
    'Set a real COMMERCE_DATABASE_URL before seeding promotions.',
  );
}

const now = Date.now();
const promotions = [
  {
    id: 'f1000000-0000-4000-8000-000000000001',
    code: 'NEXUS10',
    description: 'Giảm 10% cho đơn hàng từ 500.000đ, tối đa 100.000đ.',
    discountType: 'PERCENT',
    discountValue: 1000,
    maximumDiscountAmount: '100000',
    minimumOrderAmount: '500000',
    usageLimit: 1000,
    perUserLimit: 1,
    scope: 'PLATFORM',
    shopId: null,
    startsAt: new Date(now - 3 * 86400000),
    endsAt: new Date(now + 30 * 86400000),
    status: 'ACTIVE',
  },
  {
    id: 'f1000000-0000-4000-8000-000000000002',
    code: 'SHIP30',
    description: 'Hỗ trợ phí giao hàng tối đa 30.000đ.',
    discountType: 'FIXED_VND',
    discountValue: 30000,
    maximumDiscountAmount: null,
    minimumOrderAmount: '300000',
    usageLimit: 1000,
    perUserLimit: 1,
    scope: 'PLATFORM',
    shopId: null,
    startsAt: new Date(now - 3 * 86400000),
    endsAt: new Date(now + 30 * 86400000),
    status: 'ACTIVE',
  },
  {
    id: 'f1000000-0000-4000-8000-000000000003',
    code: 'WELCOME20',
    description: 'Mã chào bạn mới đã hết hạn.',
    discountType: 'PERCENT',
    discountValue: 2000,
    maximumDiscountAmount: '120000',
    minimumOrderAmount: '300000',
    usageLimit: 1000,
    perUserLimit: 1,
    scope: 'PLATFORM',
    shopId: null,
    startsAt: new Date(now - 30 * 86400000),
    endsAt: new Date(now - 3 * 86400000),
    status: 'EXPIRED',
  },
];

async function main() {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 7000,
    max: 1,
  });
  try {
    for (const promotion of promotions) {
      await pool.query(
        `INSERT INTO commerce.promotions (
          id, code, description, discount_type, discount_value,
          maximum_discount_amount, minimum_order_amount, usage_limit,
          per_user_limit, scope, shop_id, starts_at, ends_at, status
        ) VALUES (
          $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
        )
        ON CONFLICT (id) DO UPDATE SET
          code = EXCLUDED.code,
          description = EXCLUDED.description,
          discount_type = EXCLUDED.discount_type,
          discount_value = EXCLUDED.discount_value,
          maximum_discount_amount = EXCLUDED.maximum_discount_amount,
          minimum_order_amount = EXCLUDED.minimum_order_amount,
          usage_limit = EXCLUDED.usage_limit,
          per_user_limit = EXCLUDED.per_user_limit,
          scope = EXCLUDED.scope,
          shop_id = EXCLUDED.shop_id,
          starts_at = EXCLUDED.starts_at,
          ends_at = EXCLUDED.ends_at,
          status = EXCLUDED.status,
          updated_at = NOW()`,
        [
          promotion.id,
          promotion.code,
          promotion.description,
          promotion.discountType,
          promotion.discountValue,
          promotion.maximumDiscountAmount,
          promotion.minimumOrderAmount,
          promotion.usageLimit,
          promotion.perUserLimit,
          promotion.scope,
          promotion.shopId,
          promotion.startsAt,
          promotion.endsAt,
          promotion.status,
        ],
      );
    }
    console.log(
      '[promotion:seed] SUCCESS: Seeded NEXUS10, SHIP30, and WELCOME20.',
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`[promotion:seed] FAILED: ${error.message || error}`);
  process.exitCode = 1;
});
