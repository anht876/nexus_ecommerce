import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuctionCode1710000008000 implements MigrationInterface {
  name = 'AddAuctionCode1710000008000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE auctions ADD COLUMN IF NOT EXISTS auction_code VARCHAR(32)',
    );
    await queryRunner.query(`
      UPDATE auctions
      SET auction_code = 'AUC-' || TO_CHAR(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(id::text, '-', '') FROM 1 FOR 8))
      WHERE auction_code IS NULL
    `);
    await queryRunner.query(
      'ALTER TABLE auctions ALTER COLUMN auction_code SET NOT NULL',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_auctions_auction_code ON auctions (auction_code)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_auctions_auction_code');
    await queryRunner.query(
      'ALTER TABLE auctions DROP COLUMN IF EXISTS auction_code',
    );
  }
}
