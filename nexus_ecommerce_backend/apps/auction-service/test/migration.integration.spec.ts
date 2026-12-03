import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { InitAuctionSchema1710000000000 } from '../src/database/migrations/1710000000000-InitAuctionSchema.js';
import { AddAuctionInvites1710000001000 } from '../src/database/migrations/1710000001000-AddAuctionInvites.js';
import { AddAuctionEligibilityProjection1710000002000 } from '../src/database/migrations/1710000002000-AddAuctionEligibilityProjection.js';
import { AddAuctionSettlement1710000003000 } from '../src/database/migrations/1710000003000-AddAuctionSettlement.js';
import { UniqueActiveAuctionsPerSku1710000006000 } from '../src/database/migrations/1710000006000-UniqueActiveAuctionsPerSku.js';
import { AddAuctionDeposits1710000007000 } from '../src/database/migrations/1710000007000-AddAuctionDeposits.js';
import {
  AUCTION_MANUAL_DB_NAME,
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
} from '../src/database/database-url.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error(
    'Auction integration tests refuse to run with NODE_ENV=production.',
  );
}
const baseUrl = resolveAuctionDatabaseUrl();

const TABLES = [
  'auctions',
  'bids',
  'outbox',
  'processed_messages',
  'auction_audit',
  'auction_invites',
  'auction_eligibility_projection',
  'auction_eligibility_penalties',
  'auction_eligibility_policy',
  'auction_settlements',
  'auction_deposits',
];

const STATUSES = [
  'DRAFT',
  'SCHEDULED',
  'ACTIVE',
  'ENDED',
  'SETTLED',
  'CANCELLED',
];

function testDbName(): string {
  const parsed = new URL(baseUrl);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (
    !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname) ||
    name !== AUCTION_MANUAL_DB_NAME
  ) {
    throw new Error(
      `Integration tests require local ${AUCTION_MANUAL_DB_NAME} credentials.`,
    );
  }
  return AUCTION_TEST_DB_NAME;
}

function testDbUrl(): string {
  const url = new URL(baseUrl);
  url.pathname = `/${testDbName()}`;
  return url.toString();
}

function maintenanceUrl(): string {
  const url = new URL(baseUrl);
  url.pathname = '/postgres';
  return url.toString();
}

async function canReach(): Promise<boolean> {
  const ds = new DataSource({ type: 'postgres', url: maintenanceUrl() });
  try {
    await ds.initialize();
    await ds.query('SELECT 1');
    await ds.destroy();
    return true;
  } catch {
    return false;
  }
}

const available = await canReach();
if (!available)
  throw new Error(
    'PostgreSQL is required for Auction migration integration tests; no tests were skipped.',
  );

describe('Auction migration (integration)', () => {
  let ds: DataSource;

  beforeAll(async () => {
    const admin = new DataSource({ type: 'postgres', url: maintenanceUrl() });
    await admin.initialize();
    try {
      const name = testDbName();
      const exists = await admin.query(
        'SELECT 1 FROM pg_database WHERE datname = $1',
        [name],
      );
      if (exists.length === 0) {
        await admin.query(`CREATE DATABASE "${name}"`);
      }
    } finally {
      await admin.destroy();
    }

    ds = new DataSource({ type: 'postgres', url: testDbUrl() });
    await ds.initialize();
    await ds.query('DROP SCHEMA public CASCADE');
    await ds.query('CREATE SCHEMA public');
  });

  afterAll(async () => {
    if (ds) {
      await ds.destroy().catch(() => undefined);
    }
    const admin = new DataSource({ type: 'postgres', url: maintenanceUrl() });
    await admin.initialize();
    try {
      await admin.query(
        `DROP DATABASE IF EXISTS "${testDbName()}" WITH (FORCE)`,
      );
    } finally {
      await admin.destroy();
    }
  });

  it('applies up() and down() against a real database', async () => {
    const migration = new InitAuctionSchema1710000000000();
    const runner = ds.createQueryRunner();
    await runner.connect();

    try {
      await migration.up(runner);
      const invitesMigration = new AddAuctionInvites1710000001000();
      await invitesMigration.up(runner);
      const eligibilityMigration =
        new AddAuctionEligibilityProjection1710000002000();
      await eligibilityMigration.up(runner);
      const settlementMigration = new AddAuctionSettlement1710000003000();
      await settlementMigration.up(runner);
      const uniqueActiveAuctionsPerSkuMigration =
        new UniqueActiveAuctionsPerSku1710000006000();
      await uniqueActiveAuctionsPerSkuMigration.up(runner);
      const depositsMigration = new AddAuctionDeposits1710000007000();
      await depositsMigration.up(runner);

      // All tables created
      const tables = await runner.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        [TABLES],
      );
      expect(tables.length).toBe(TABLES.length);

      const depositColumns = await runner.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'auctions'
           AND column_name = ANY($1::text[])`,
        [['deposit_rate', 'deposit_amount']],
      );
      expect(
        depositColumns
          .map((row: { column_name: string }) => row.column_name)
          .sort(),
      ).toEqual(['deposit_amount', 'deposit_rate']);

      const activeAuctionIndex = await runner.query(
        `SELECT indexdef FROM pg_indexes
         WHERE indexname = 'idx_auctions_active_product_sku'`,
      );
      expect(activeAuctionIndex).toHaveLength(1);
      expect(activeAuctionIndex[0].indexdef).toContain('(product_id, sku_id)');

      const productId = '10000000-0000-4000-8000-000000000001';
      const skuIdA = '20000000-0000-4000-8000-000000000001';
      const skuIdB = '20000000-0000-4000-8000-000000000002';
      const sellerId = '30000000-0000-4000-8000-000000000001';
      const insertAuction = (skuId: string, status: string) =>
        runner.query(
          `INSERT INTO auctions
             (product_id, sku_id, seller_id, starting_price, bid_increment,
              start_at, end_at, status)
           VALUES ($1, $2, $3, 100, 10, now() + interval '1 hour',
                   now() + interval '2 hours', $4)`,
          [productId, skuId, sellerId, status],
        );

      await insertAuction(skuIdA, 'ENDED');
      await insertAuction(skuIdA, 'CANCELLED');
      await insertAuction(skuIdA, 'SCHEDULED');
      await insertAuction(skuIdB, 'SCHEDULED');
      await expect(insertAuction(skuIdA, 'ACTIVE')).rejects.toMatchObject({
        driverError: expect.objectContaining({
          code: '23505',
          constraint: 'idx_auctions_active_product_sku',
        }),
      });

      await runner.query('DELETE FROM auctions');

      // processed_messages composite unique (message_id, consumer_name)
      const uniqueIndexes = await runner.query(
        `SELECT indexname FROM pg_indexes
         WHERE indexname = 'uq_processed_messages_message_consumer'`,
      );
      expect(uniqueIndexes.length).toBe(1);

      // bids.idempotency_key is NOT NULL
      const idempotencyCol = await runner.query(
        `SELECT is_nullable FROM information_schema.columns
         WHERE table_name = 'bids' AND column_name = 'idempotency_key'`,
      );
      expect(idempotencyCol[0].is_nullable).toBe('NO');

      // status CHECK covers all six statuses
      const checks = await runner.query(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
         WHERE conrelid = 'auctions'::regclass AND contype = 'c'`,
      );
      const checkText = checks.map((r: { def: string }) => r.def).join('\n');
      for (const status of STATUSES) {
        expect(checkText).toContain(`'${status}'`);
      }

      await uniqueActiveAuctionsPerSkuMigration.down(runner);
      await depositsMigration.down(runner);
      await settlementMigration.down(runner);
      await eligibilityMigration.down(runner);
      await invitesMigration.down(runner);
      await migration.down(runner);

      const remaining = await runner.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        [TABLES],
      );
      expect(remaining.length).toBe(0);
    } finally {
      await runner.release();
    }
  });
});
