import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NEB-76: device tokens (push channel) and per-device delivery results.
 *
 * device_tokens:
 * - token_sha256 is the global lookup/uniqueness key (UNIQUE across ALL
 *   users): registering the same device under another user transfers
 *   ownership instead of duplicating the row, so one physical device never
 *   receives pushes for two accounts.
 * - token_encrypted holds the raw registration token encrypted with
 *   AES-256-GCM (key from DEVICE_TOKEN_ENCRYPTION_KEY). The plaintext token
 *   is never stored, logged or returned by the API; it is only decrypted
 *   in memory right before an FCM send.
 *
 * delivery_attempt_devices: per-token outcome of one delivery attempt.
 * delivery_attempts has no device dimension, and NEB-77 retries must not
 * re-send to devices that already received the notification, so each
 * attempt records one row per targeted device:
 * - device_token_id is nullable because confirmed-dead tokens are deleted
 *   automatically after the send;
 * - token_sha256 is the stable correlation key that survives that deletion
 *   (raw tokens are never stored here).
 */
export class AddDeviceTokensAndPushResults1793836800000 implements MigrationInterface {
  name = 'AddDeviceTokensAndPushResults1793836800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE device_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        token_sha256 char(64) NOT NULL,
        token_encrypted text NOT NULL,
        platform varchar(20) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_device_tokens_sha256 UNIQUE (token_sha256),
        CONSTRAINT device_tokens_platform_check
          CHECK (platform IN ('ANDROID', 'IOS', 'WEB'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_device_tokens_user ON device_tokens (user_id)`,
    );

    await queryRunner.query(`
      CREATE TABLE delivery_attempt_devices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        attempt_id uuid NOT NULL
          REFERENCES delivery_attempts (id) ON DELETE CASCADE,
        notification_id uuid NOT NULL
          REFERENCES notifications (id) ON DELETE CASCADE,
        device_token_id uuid,
        token_sha256 char(64) NOT NULL,
        status varchar(10) NOT NULL,
        error_code varchar(100),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT delivery_attempt_devices_status_check
          CHECK (status IN ('SENT', 'FAILED'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_delivery_attempt_devices_notification ON delivery_attempt_devices (notification_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_delivery_attempt_devices_attempt ON delivery_attempt_devices (attempt_id)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS delivery_attempt_devices`);
    await queryRunner.query(`DROP TABLE IF EXISTS device_tokens`);
  }
}
