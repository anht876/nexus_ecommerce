import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuctionDeposits1710000007000 implements MigrationInterface {
  name = 'AddAuctionDeposits1710000007000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE auctions ADD COLUMN deposit_rate numeric(10, 2)',
    );
    await queryRunner.query(
      'ALTER TABLE auctions ADD COLUMN deposit_amount bigint',
    );
    await queryRunner.query(`
      CREATE TABLE auction_deposits (
        user_id uuid NOT NULL,
        auction_id uuid NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
        amount bigint NOT NULL CHECK (amount > 0),
        idempotency_key varchar(100) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, auction_id),
        UNIQUE (user_id, idempotency_key)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_auction_deposits_auction_id ON auction_deposits (auction_id)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS auction_deposits');
    await queryRunner.query(
      'ALTER TABLE auctions DROP COLUMN IF EXISTS deposit_amount',
    );
    await queryRunner.query(
      'ALTER TABLE auctions DROP COLUMN IF EXISTS deposit_rate',
    );
  }
}
