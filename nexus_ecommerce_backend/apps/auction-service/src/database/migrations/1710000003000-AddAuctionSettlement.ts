import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuctionSettlement1710000003000 implements MigrationInterface {
  name = 'AddAuctionSettlement1710000003000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE auctions ADD COLUMN sku_id uuid');
    await queryRunner.query(`
      CREATE TABLE auction_settlements (
        id uuid PRIMARY KEY,
        auction_id uuid NOT NULL UNIQUE REFERENCES auctions(id) ON DELETE RESTRICT,
        winner_id uuid,
        final_price numeric(14, 2),
        payment_deadline timestamptz,
        status varchar(24) NOT NULL CHECK (status IN (
          'FAILED', 'AWAITING_ORDER', 'AWAITING_PAYMENT', 'PAID', 'PAYMENT_TIMEOUT'
        )),
        order_id varchar(120) UNIQUE,
        paid_at timestamptz,
        timeout_emitted_at timestamptz,
        settled_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((winner_id IS NULL) = (final_price IS NULL)),
        CHECK ((winner_id IS NULL) = (payment_deadline IS NULL))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_auction_settlements_timeout
      ON auction_settlements (payment_deadline, id)
      WHERE status IN ('AWAITING_ORDER', 'AWAITING_PAYMENT')
    `);
    await queryRunner.query(
      'ALTER TABLE outbox ADD COLUMN aggregate_sequence integer',
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_outbox_aggregate_sequence
      ON outbox (aggregate_id, aggregate_sequence)
      WHERE aggregate_sequence IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS uq_outbox_aggregate_sequence',
    );
    await queryRunner.query(
      'ALTER TABLE outbox DROP COLUMN IF EXISTS aggregate_sequence',
    );
    await queryRunner.query('DROP TABLE IF EXISTS auction_settlements');
    await queryRunner.query(
      'ALTER TABLE auctions DROP COLUMN IF EXISTS sku_id',
    );
  }
}
