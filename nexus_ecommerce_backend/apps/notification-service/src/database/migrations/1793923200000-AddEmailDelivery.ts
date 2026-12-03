import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NEB-75: email channel (SendGrid), dynamic templates and delivery tracking.
 *
 * user_contacts:
 * - Contact book of the notification service: user_id -> email, seeded from
 *   the UserRegistered event (payload carries the email). The email adapter
 *   resolves the recipient from notifications.user_id through this table.
 * - KNOWN LIMITATION (accepted, NEB-75): UserUpdated is still a stub event,
 *   so an email change in identity-service does NOT propagate here; the
 *   stored contact email can become stale. Identity-service is not modified
 *   in this ticket.
 * - Email is PII: masked in every log and in email_deliveries; stored
 *   plaintext here only because it is the delivery address itself.
 *
 * email_templates:
 * - Versioned Handlebars templates per (template_key, version, locale).
 *   template_key is the notification type; the seeded GENERIC key is the
 *   fallback when a type has no template of its own.
 * - required_vars is a JSON array of variable names that must be present
 *   (non-empty) at render time; rendering fails permanently when one is
 *   missing. Bodies use {{var}} (auto HTML-escaped); {{{raw}}} is rejected
 *   by the renderer to prevent stored XSS.
 *
 * email_deliveries:
 * - One row per send of one notification (a retry creates a new row).
 *   provider_message_id is the SendGrid X-Message-Id (UNIQUE when known) and
 *   the correlation key for webhook events; recipient_email_masked never
 *   stores the raw address.
 * - Status machine: PENDING -> SENT -> DELIVERED / BOUNCED / FAILED. SENT is
 *   provider acceptance; DELIVERED/BOUNCED come from the signed webhook only.
 *
 * email_delivery_events:
 * - Filtered, masked webhook event log. UNIQUE sg_event_id makes webhook
 *   processing idempotent across SendGrid retries/replays. email_delivery_id
 *   is nullable for events that could not be correlated to a delivery.
 */
export class AddEmailDelivery1793923200000 implements MigrationInterface {
  name = 'AddEmailDelivery1793923200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE user_contacts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        email varchar(320) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_user_contacts_user UNIQUE (user_id)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE email_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        template_key varchar(100) NOT NULL,
        version integer NOT NULL,
        locale varchar(10) NOT NULL,
        subject text NOT NULL,
        body text NOT NULL,
        required_vars jsonb NOT NULL DEFAULT '[]',
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_email_templates_key_version_locale
          UNIQUE (template_key, version, locale),
        CONSTRAINT email_templates_version_check CHECK (version >= 1)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE email_deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        notification_id uuid NOT NULL
          REFERENCES notifications (id) ON DELETE CASCADE,
        provider_message_id varchar(200),
        recipient_email_masked varchar(200) NOT NULL,
        template_key varchar(100),
        template_version integer,
        locale varchar(10),
        status varchar(20) NOT NULL DEFAULT 'PENDING',
        error_code varchar(100),
        sent_at timestamptz,
        last_event_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_email_deliveries_provider_message
          UNIQUE (provider_message_id),
        CONSTRAINT email_deliveries_status_check
          CHECK (status IN ('PENDING', 'SENT', 'DELIVERED', 'BOUNCED', 'FAILED'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_email_deliveries_notification ON email_deliveries (notification_id)`,
    );

    await queryRunner.query(`
      CREATE TABLE email_delivery_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email_delivery_id uuid
          REFERENCES email_deliveries (id) ON DELETE CASCADE,
        sg_event_id varchar(200) NOT NULL,
        event varchar(50) NOT NULL,
        status_after varchar(20),
        occurred_at timestamptz,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_email_delivery_events_sg_event UNIQUE (sg_event_id)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_email_delivery_events_delivery ON email_delivery_events (email_delivery_id)`,
    );

    // Seed the GENERIC fallback template (vi is the default locale, en for
    // bilingual support per SRS). {{title}} / {{content}} are auto-escaped.
    const genericBody = (lang: string, footer: string): string =>
      `<!doctype html>\n<html lang="${lang}">\n<head><meta charset="utf-8"></head>\n<body>\n<h1>{{title}}</h1>\n<div>{{content}}</div>\n<hr>\n<p>${footer}</p>\n</body>\n</html>\n`;
    await queryRunner.query(
      `INSERT INTO email_templates
         (template_key, version, locale, subject, body, required_vars, is_active)
       VALUES
         ('GENERIC', 1, 'vi', $1, $2, '["content"]', true),
         ('GENERIC', 1, 'en', $3, $4, '["content"]', true)`,
      [
        '[Nexus] {{title}}',
        genericBody(
          'vi',
          'Email này được gửi tự động bởi Nexus. Vui lòng không trả lời.',
        ),
        '[Nexus] {{title}}',
        genericBody(
          'en',
          'This email was sent automatically by Nexus. Please do not reply.',
        ),
      ],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS email_delivery_events`);
    await queryRunner.query(`DROP TABLE IF EXISTS email_deliveries`);
    await queryRunner.query(`DROP TABLE IF EXISTS email_templates`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_contacts`);
  }
}
