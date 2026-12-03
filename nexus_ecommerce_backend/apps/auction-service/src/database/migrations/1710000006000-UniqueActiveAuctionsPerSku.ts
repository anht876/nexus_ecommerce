import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UniqueActiveAuctionsPerSku1710000006000 implements MigrationInterface {
  name = 'UniqueActiveAuctionsPerSku1710000006000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_auctions_active_product');
    await queryRunner.query(`
      CREATE UNIQUE INDEX idx_auctions_active_product_sku
      ON auctions (product_id, sku_id)
      WHERE status IN ('SCHEDULED', 'ACTIVE');
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_auctions_active_product_sku',
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX idx_auctions_active_product
      ON auctions (product_id)
      WHERE status IN ('SCHEDULED', 'ACTIVE');
    `);
  }
}
