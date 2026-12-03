import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NEB-73: event-to-notification rules and notification history.
 *
 * - title: display title produced by the rules engine; channel adapters
 *   already accept a title (ChannelSendRequest) but dispatch had no column to
 *   read it from and always passed null.
 * - uq_notifications_event_user_channel: dedup key required by NEB-73
 *   (eventId + recipient + channel). PostgreSQL treats NULLs as distinct in
 *   unique constraints, so rows with source_event_id NULL (manual/admin) or
 *   user_id NULL (system-wide notifications) never conflict — only rule-created
 *   rows (both always set) are deduplicated.
 * - idx_notifications_user_created: pagination of GET /notifications
 *   (per-user, newest first).
 * - idx_notifications_user_unread: partial index for the unread-count query.
 */
export class AddNotificationRulesAndHistory1794009600000 implements MigrationInterface {
  name = 'AddNotificationRulesAndHistory1794009600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE notifications ADD COLUMN title varchar(200)`,
    );
    await queryRunner.query(
      `ALTER TABLE notifications
         ADD CONSTRAINT uq_notifications_event_user_channel
         UNIQUE (source_event_id, user_id, channel)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_notifications_user_created
         ON notifications (user_id, created_at DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_notifications_user_unread
         ON notifications (user_id)
         WHERE read_at IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_notifications_user_unread`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_notifications_user_created`,
    );
    await queryRunner.query(
      `ALTER TABLE notifications
         DROP CONSTRAINT IF EXISTS uq_notifications_event_user_channel`,
    );
    await queryRunner.query(
      `ALTER TABLE notifications DROP COLUMN IF EXISTS title`,
    );
  }
}
