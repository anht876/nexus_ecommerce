import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NEB-71: initial Notification Service schema.
 * Service-owned database; no cross-service foreign keys.
 */
export class InitNotificationSchema1793577600000 implements MigrationInterface {
  name = 'InitNotificationSchema1793577600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid,
        type varchar(100) NOT NULL,
        channel varchar(20) NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'PENDING',
        content text NOT NULL,
        source_event_id uuid,
        trace_id varchar(200),
        sent_at timestamptz,
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT notifications_status_check
          CHECK (status IN ('PENDING', 'SENT', 'DELIVERED', 'FAILED', 'BOUNCED')),
        CONSTRAINT notifications_channel_check
          CHECK (channel IN ('EMAIL', 'PUSH'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_notifications_user_id ON notifications (user_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_notifications_status ON notifications (status)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_notifications_source_event_id ON notifications (source_event_id)`,
    );

    await queryRunner.query(`
      CREATE TABLE notification_preferences (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        notification_type varchar(100) NOT NULL,
        channel varchar(20) NOT NULL,
        enabled boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_notification_preferences_user_type_channel
          UNIQUE (user_id, notification_type, channel),
        CONSTRAINT notification_preferences_channel_check
          CHECK (channel IN ('EMAIL', 'PUSH'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_notification_preferences_user ON notification_preferences (user_id)`,
    );

    await queryRunner.query(`
      CREATE TABLE delivery_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        notification_id uuid NOT NULL
          REFERENCES notifications (id) ON DELETE CASCADE,
        attempt_no integer NOT NULL,
        channel varchar(20) NOT NULL,
        status varchar(20) NOT NULL,
        error_code varchar(100),
        error_detail text,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_delivery_attempts_notification_attempt
          UNIQUE (notification_id, attempt_no)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_delivery_attempts_notification ON delivery_attempts (notification_id)`,
    );

    await queryRunner.query(`
      CREATE TABLE processed_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        message_id uuid NOT NULL,
        consumer_name varchar(150) NOT NULL,
        event_type varchar(100) NOT NULL,
        trace_id varchar(200),
        processed_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_processed_messages_message_consumer
          UNIQUE (message_id, consumer_name)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS processed_messages`);
    await queryRunner.query(`DROP TABLE IF EXISTS delivery_attempts`);
    await queryRunner.query(`DROP TABLE IF EXISTS notification_preferences`);
    await queryRunner.query(`DROP TABLE IF EXISTS notifications`);
  }
}
