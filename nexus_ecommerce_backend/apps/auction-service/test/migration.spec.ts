import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { AUCTION_MIGRATIONS } from '../src/database/data-source.js';
import { InitAuctionSchema1710000000000 } from '../src/database/migrations/1710000000000-InitAuctionSchema.js';
import { UniqueActiveAuctionsPerSku1710000006000 } from '../src/database/migrations/1710000006000-UniqueActiveAuctionsPerSku.js';
import { AddAuctionDeposits1710000007000 } from '../src/database/migrations/1710000007000-AddAuctionDeposits.js';

describe('InitAuctionSchema Migration', () => {
  it('should have up() method creating all required tables and indexes', async () => {
    const migration = new InitAuctionSchema1710000000000();
    const executedQueries: string[] = [];

    const mockQueryRunner = {
      query: vi.fn().mockImplementation((sql: string) => {
        executedQueries.push(sql);
        return Promise.resolve();
      }),
    } as unknown as QueryRunner;

    await migration.up(mockQueryRunner);

    const fullSql = executedQueries.join('\n');
    expect(fullSql).toContain('CREATE TABLE IF NOT EXISTS auctions');
    expect(fullSql).toContain('CREATE TABLE IF NOT EXISTS bids');
    expect(fullSql).toContain('CREATE TABLE IF NOT EXISTS outbox');
    expect(fullSql).toContain('CREATE TABLE IF NOT EXISTS processed_messages');
    expect(fullSql).toContain('CREATE TABLE IF NOT EXISTS auction_audit');

    // Partial unique index for active auctions
    expect(fullSql).toContain('idx_auctions_active_product');
    expect(fullSql).toContain("WHERE status IN ('SCHEDULED', 'ACTIVE')");

    // Scheduler indexes
    expect(fullSql).toContain('idx_auctions_scheduler_start');
    expect(fullSql).toContain('idx_auctions_scheduler_end');

    // Bid indexes
    expect(fullSql).toContain('idx_bids_auction_amount');
    expect(fullSql).toContain('uq_bids_auction_bidder_idempotency');

    // Outbox relay index
    expect(fullSql).toContain('idx_outbox_pending_relay');

    // processed_messages idempotency key is (message_id, consumer_name)
    expect(fullSql).toContain('uq_processed_messages_message_consumer');
    expect(fullSql).toContain('UNIQUE (message_id, consumer_name)');
  });

  it('should have down() method dropping all tables with CASCADE in reverse order', async () => {
    const migration = new InitAuctionSchema1710000000000();
    const executedQueries: string[] = [];

    const mockQueryRunner = {
      query: vi.fn().mockImplementation((sql: string) => {
        executedQueries.push(sql);
        return Promise.resolve();
      }),
    } as unknown as QueryRunner;

    await migration.down(mockQueryRunner);

    const fullSql = executedQueries.join('\n');
    expect(fullSql).toContain('DROP TABLE IF EXISTS auction_audit CASCADE');
    expect(fullSql).toContain(
      'DROP TABLE IF EXISTS processed_messages CASCADE',
    );
    expect(fullSql).toContain('DROP TABLE IF EXISTS outbox CASCADE');
    expect(fullSql).toContain('DROP TABLE IF EXISTS bids CASCADE');
    expect(fullSql).toContain('DROP TABLE IF EXISTS auctions CASCADE');
  });
});

describe('UniqueActiveAuctionsPerSku Migration', () => {
  it('is registered in the Auction data source', () => {
    expect(AUCTION_MIGRATIONS).toContain(
      UniqueActiveAuctionsPerSku1710000006000,
    );
  });

  it('replaces the product-only index with the active product and SKU index', async () => {
    const migration = new UniqueActiveAuctionsPerSku1710000006000();
    const executedQueries: string[] = [];
    const queryRunner = {
      query: vi.fn(async (sql: string) => {
        executedQueries.push(sql);
      }),
    } as unknown as QueryRunner;

    await migration.up(queryRunner);

    expect(executedQueries[0]).toContain(
      'DROP INDEX IF EXISTS idx_auctions_active_product',
    );
    expect(executedQueries[1]).toContain('ON auctions (product_id, sku_id)');
    expect(executedQueries[1]).toContain(
      "WHERE status IN ('SCHEDULED', 'ACTIVE')",
    );
  });

  it('restores the previous partial unique index on rollback', async () => {
    const migration = new UniqueActiveAuctionsPerSku1710000006000();
    const executedQueries: string[] = [];
    const queryRunner = {
      query: vi.fn(async (sql: string) => {
        executedQueries.push(sql);
      }),
    } as unknown as QueryRunner;

    await migration.down(queryRunner);

    expect(executedQueries[0]).toContain(
      'DROP INDEX IF EXISTS idx_auctions_active_product_sku',
    );
    expect(executedQueries[1]).toContain('ON auctions (product_id)');
    expect(executedQueries[1]).toContain(
      "WHERE status IN ('SCHEDULED', 'ACTIVE')",
    );
  });
});

describe('AddAuctionDeposits Migration', () => {
  it('is registered and adds local deposit columns and records', async () => {
    expect(AUCTION_MIGRATIONS).toContain(AddAuctionDeposits1710000007000);
    const migration = new AddAuctionDeposits1710000007000();
    const executedQueries: string[] = [];
    const queryRunner = {
      query: vi.fn(async (sql: string) => {
        executedQueries.push(sql);
      }),
    } as unknown as QueryRunner;

    await migration.up(queryRunner);

    const fullSql = executedQueries.join('\n');
    expect(fullSql).toContain('ADD COLUMN deposit_rate numeric(10, 2)');
    expect(fullSql).toContain('ADD COLUMN deposit_amount bigint');
    expect(fullSql).toContain('CREATE TABLE auction_deposits');
    expect(fullSql).not.toContain('REFERENCES wallet_accounts');
  });

  it('removes the deposit table and both columns when rolled back', async () => {
    const migration = new AddAuctionDeposits1710000007000();
    const executedQueries: string[] = [];
    const queryRunner = {
      query: vi.fn(async (sql: string) => {
        executedQueries.push(sql);
      }),
    } as unknown as QueryRunner;

    await migration.down(queryRunner);

    expect(executedQueries.join('\n')).toContain(
      'DROP TABLE IF EXISTS auction_deposits',
    );
    expect(executedQueries.join('\n')).toContain(
      'DROP COLUMN IF EXISTS deposit_amount',
    );
    expect(executedQueries.join('\n')).toContain(
      'DROP COLUMN IF EXISTS deposit_rate',
    );
  });
});
