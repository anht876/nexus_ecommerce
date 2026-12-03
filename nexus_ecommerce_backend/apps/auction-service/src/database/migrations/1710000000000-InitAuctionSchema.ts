import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitAuctionSchema1710000000000 implements MigrationInterface {
  name = 'InitAuctionSchema1710000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    // 1. auctions table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS auctions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        product_id UUID NOT NULL,
        seller_id UUID NOT NULL,
        starting_price DECIMAL(14, 2) NOT NULL CHECK (starting_price >= 0),
        bid_increment DECIMAL(14, 2) NOT NULL CHECK (bid_increment > 0),
        start_at TIMESTAMPTZ NOT NULL,
        end_at TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
        status VARCHAR(30) NOT NULL DEFAULT 'DRAFT'
          CHECK (status IN ('DRAFT', 'SCHEDULED', 'ACTIVE', 'ENDED', 'CANCELLED', 'SETTLED')),
        visibility VARCHAR(30) NOT NULL DEFAULT 'PUBLIC'
          CHECK (visibility IN ('PUBLIC', 'RESTRICTED')),
        current_highest_bid DECIMAL(14, 2) NULL,
        highest_bidder_id UUID NULL,
        version INTEGER NOT NULL DEFAULT 1,
        extension_count INTEGER NOT NULL DEFAULT 0 CHECK (extension_count >= 0),
        winner_id UUID NULL,
        final_price DECIMAL(14, 2) NULL,
        settled_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. bids table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS bids (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
        bidder_id UUID NOT NULL,
        amount DECIMAL(14, 2) NOT NULL CHECK (amount > 0),
        placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        idempotency_key VARCHAR(120) NOT NULL
      );
    `);

    // 3. outbox table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS outbox (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        aggregate_id VARCHAR(120) NOT NULL,
        event_type VARCHAR(100) NOT NULL,
        event_version INTEGER NOT NULL DEFAULT 1,
        payload JSONB NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
        retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
        last_error TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        published_at TIMESTAMPTZ NULL
      );
    `);

    // 4. processed_messages table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS processed_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        message_id VARCHAR(120) NOT NULL,
        consumer_name VARCHAR(100) NOT NULL,
        processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_processed_messages_message_consumer
          UNIQUE (message_id, consumer_name)
      );
    `);

    // 5. auction_audit table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS auction_audit (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        auction_id UUID NULL,
        actor_id UUID NULL,
        action VARCHAR(100) NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Indexes & Constraints
    // Partial unique index: at most one active/scheduled auction per product
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_auctions_active_product
      ON auctions (product_id)
      WHERE status IN ('SCHEDULED', 'ACTIVE');
    `);

    // Scheduler indexes for opening and closing auctions
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_auctions_scheduler_start
      ON auctions (status, start_at);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_auctions_scheduler_end
      ON auctions (status, end_at);
    `);

    // Bids indexes: fast top bid query & client idempotency
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_bids_auction_amount
      ON bids (auction_id, amount DESC, placed_at ASC);
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_bids_auction_bidder_idempotency
      ON bids (auction_id, bidder_id, idempotency_key);
    `);

    // Outbox pending relay index
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_outbox_pending_relay
      ON outbox (status, created_at ASC)
      WHERE status IN ('PENDING', 'FAILED');
    `);

    // General foreign query indexes
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_auctions_seller_id ON auctions (seller_id);
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_bids_bidder_id ON bids (bidder_id);
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_auction_audit_auction_id ON auction_audit (auction_id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS auction_audit CASCADE;');
    await queryRunner.query('DROP TABLE IF EXISTS processed_messages CASCADE;');
    await queryRunner.query('DROP TABLE IF EXISTS outbox CASCADE;');
    await queryRunner.query('DROP TABLE IF EXISTS bids CASCADE;');
    await queryRunner.query('DROP TABLE IF EXISTS auctions CASCADE;');
  }
}
