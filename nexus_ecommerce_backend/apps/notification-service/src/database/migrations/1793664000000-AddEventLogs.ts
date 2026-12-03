import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NEB-72: immutable event log table.
 * One row per event published or received by the Notification Service.
 * UNIQUE (event_id, action) gives idempotency on redelivery; indexes support
 * the admin list API (newest first, filter by eventType / traceId).
 */
export class AddEventLogs1793664000000 implements MigrationInterface {
  name = 'AddEventLogs1793664000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE event_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        action varchar(20) NOT NULL,
        event_type varchar(100) NOT NULL,
        event_id uuid NOT NULL,
        trace_id varchar(200),
        operator varchar(150) NOT NULL,
        message jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT event_logs_action_check CHECK (action IN ('PUBLISH', 'RECEIVE')),
        CONSTRAINT uq_event_logs_event_action UNIQUE (event_id, action)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_event_logs_created_at ON event_logs (created_at)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_event_logs_event_type ON event_logs (event_type)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_event_logs_trace_id ON event_logs (trace_id)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_event_logs_trace_id`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_event_logs_event_type`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_event_logs_created_at`);
    await queryRunner.query(`DROP TABLE IF EXISTS event_logs`);
  }
}
