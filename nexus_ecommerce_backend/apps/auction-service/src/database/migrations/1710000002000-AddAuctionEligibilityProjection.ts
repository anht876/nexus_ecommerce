import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuctionEligibilityProjection1710000002000 implements MigrationInterface {
  name = 'AddAuctionEligibilityProjection1710000002000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE auction_eligibility_projection (
        user_id uuid PRIMARY KEY,
        account_status varchar(20),
        reputation_score numeric(8, 2),
        trust_level varchar(80),
        enforcement_enabled boolean NOT NULL,
        min_reputation_to_bid numeric(8, 2) NOT NULL,
        min_reputation_to_sell numeric(8, 2) NOT NULL,
        last_account_event_at timestamptz,
        last_reputation_event_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE auction_eligibility_penalties (
        penalty_id varchar(160) PRIMARY KEY,
        user_id uuid NOT NULL,
        restricted_actions jsonb NOT NULL,
        restriction_until timestamptz,
        event_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE auction_eligibility_policy (
        config_key varchar(120) PRIMARY KEY,
        config_value jsonb NOT NULL,
        event_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_auction_eligibility_policy_key
          CHECK (config_key IN ('FEATURE_REPUTATION_ENFORCEMENT', 'MIN_REPUTATION_TO_BID', 'MIN_REPUTATION_TO_SELL'))
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_auction_eligibility_penalties_user ON auction_eligibility_penalties(user_id, restriction_until)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS auction_eligibility_penalties',
    );
    await queryRunner.query('DROP TABLE IF EXISTS auction_eligibility_policy');
    await queryRunner.query(
      'DROP TABLE IF EXISTS auction_eligibility_projection',
    );
  }
}
