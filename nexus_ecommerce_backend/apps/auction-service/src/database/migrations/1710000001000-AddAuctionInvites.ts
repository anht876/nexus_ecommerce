import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuctionInvites1710000001000 implements MigrationInterface {
  name = 'AddAuctionInvites1710000001000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE auction_invites (
      auction_id uuid NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      user_id uuid NOT NULL,
      invited_by uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (auction_id, user_id)
    )`);
    await queryRunner.query(
      'CREATE INDEX idx_auction_invites_user ON auction_invites(user_id, auction_id)',
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS auction_invites');
  }
}
