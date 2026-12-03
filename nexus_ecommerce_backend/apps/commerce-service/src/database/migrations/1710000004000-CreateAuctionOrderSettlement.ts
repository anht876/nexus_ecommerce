import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuctionOrderSettlement1710000004000 implements MigrationInterface {
  name = 'CreateAuctionOrderSettlement1710000004000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE commerce.auction_order_requests (
        auction_id uuid PRIMARY KEY,
        settlement_id uuid NOT NULL UNIQUE,
        buyer_user_id uuid NOT NULL,
        seller_user_id uuid NOT NULL,
        product_id uuid NOT NULL,
        sku_id uuid NOT NULL,
        quantity integer NOT NULL DEFAULT 1 CHECK (quantity = 1),
        final_price bigint NOT NULL CHECK (final_price > 0),
        currency_code char(3) NOT NULL DEFAULT 'VND' REFERENCES commerce.currencies(code),
        payment_deadline timestamptz NOT NULL,
        inventory_reservation_id uuid NOT NULL UNIQUE,
        inventory_reservation_expires_at timestamptz,
        address_snapshot jsonb CHECK (address_snapshot IS NULL OR jsonb_typeof(address_snapshot) = 'object'),
        order_id uuid UNIQUE REFERENCES commerce.orders(id) ON DELETE RESTRICT,
        status varchar(24) NOT NULL DEFAULT 'AWAITING_ADDRESS'
          CHECK (status IN ('AWAITING_ADDRESS', 'ORDER_CREATED', 'PAID', 'TIMED_OUT', 'RESERVATION_FAILED')),
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW(),
        CHECK (status NOT IN ('ORDER_CREATED', 'PAID') OR order_id IS NOT NULL)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX auction_order_requests_deadline_idx
      ON commerce.auction_order_requests (payment_deadline)
      WHERE status IN ('AWAITING_ADDRESS', 'ORDER_CREATED')
    `);
    await queryRunner.query(`
      CREATE TABLE commerce.event_outbox (
        id uuid PRIMARY KEY,
        event_type varchar(128) NOT NULL,
        event_version smallint NOT NULL DEFAULT 1,
        aggregate_id uuid NOT NULL,
        payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
        status varchar(16) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
        attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        occurred_at timestamptz NOT NULL DEFAULT NOW(),
        published_at timestamptz,
        last_error varchar(200)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX commerce_event_outbox_pending_idx
      ON commerce.event_outbox (occurred_at, id)
      WHERE status IN ('PENDING', 'FAILED')
    `);
    await queryRunner.query(`
      CREATE TABLE commerce.processed_messages (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        message_id uuid NOT NULL,
        consumer_name varchar(128) NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT NOW(),
        UNIQUE (message_id, consumer_name)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS commerce.processed_messages');
    await queryRunner.query(
      'DROP INDEX IF EXISTS commerce.commerce_event_outbox_pending_idx',
    );
    await queryRunner.query('DROP TABLE IF EXISTS commerce.event_outbox');
    await queryRunner.query(
      'DROP INDEX IF EXISTS commerce.auction_order_requests_deadline_idx',
    );
    await queryRunner.query(
      'DROP TABLE IF EXISTS commerce.auction_order_requests',
    );
  }
}
