import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NEB-77: durable outbox for this service's own events + persisted broker
 * health state.
 *
 * notification_outbox
 * - Every event notification-service emits is written here in the SAME database
 *   transaction as the state change that caused it (CLAUDE.md outbox rule), then
 *   published by the relay once RabbitMQ confirms availability.
 * - UNIQUE (event_id) makes the enqueue idempotent: the broker-health events
 *   reuse a per-outage eventId, so a process restart during an outage cannot
 *   insert a second MessageBrokerUnavailable for the same outage.
 * - status PENDING -> PUBLISHED. FAILED is reserved for PERMANENT publish
 *   errors (unknown event / invalid payload). A transient failure only bumps
 *   `attempts` and keeps the row PENDING: the relay never gives up after N
 *   tries, so a long outage cannot lose an event.
 * - last_error stores a SHORT reason code (varchar(64)), never a raw driver
 *   message: those can embed host, vhost or credentials.
 * - The partial index keeps the relay's claim query cheap as PUBLISHED rows
 *   accumulate.
 *
 * broker_health_state
 * - One row per broker, holding the outage currently in progress. Persisting it
 *   is what makes the outage survive a restart: on boot the service reads the
 *   row, seeds the health monitor with it, and therefore neither re-emits
 *   MessageBrokerUnavailable for the same outage nor misses the matching
 *   MessageBrokerRecovered (outage_ms is measured from the stored detected_at).
 * - unavailable_event_id / recovered_event_id are generated once, when the
 *   outage is confirmed, and used as the envelope eventId of both events.
 * - The consistency CHECK makes a half-written outage impossible: an
 *   UNAVAILABLE row always carries its outage identity and detection time.
 */
export class AddNotificationOutboxAndBrokerHealthState1794096000000 implements MigrationInterface {
  name = 'AddNotificationOutboxAndBrokerHealthState1794096000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE notification_outbox (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id uuid NOT NULL,
        event_type varchar(100) NOT NULL,
        event_version integer NOT NULL,
        domain varchar(50) NOT NULL,
        envelope jsonb NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'PENDING',
        attempts integer NOT NULL DEFAULT 0,
        last_error varchar(64),
        created_at timestamptz NOT NULL DEFAULT now(),
        published_at timestamptz,
        CONSTRAINT uq_notification_outbox_event UNIQUE (event_id),
        CONSTRAINT notification_outbox_status_check
          CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
        CONSTRAINT notification_outbox_event_version_check
          CHECK (event_version >= 1)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_notification_outbox_pending
         ON notification_outbox (created_at)
         WHERE status = 'PENDING'`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_notification_outbox_event_type
         ON notification_outbox (event_type)`,
    );

    await queryRunner.query(`
      CREATE TABLE broker_health_state (
        broker_id varchar(100) PRIMARY KEY,
        service_id varchar(100) NOT NULL,
        state varchar(20) NOT NULL DEFAULT 'AVAILABLE',
        outage_id uuid,
        unavailable_event_id uuid,
        recovered_event_id uuid,
        detected_at timestamptz,
        consecutive_failures integer NOT NULL DEFAULT 0,
        last_reason varchar(64),
        last_check_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT broker_health_state_state_check
          CHECK (state IN ('AVAILABLE', 'UNAVAILABLE')),
        CONSTRAINT broker_health_state_outage_consistency
          CHECK (
            (state = 'AVAILABLE' AND outage_id IS NULL)
            OR (
              state = 'UNAVAILABLE'
              AND outage_id IS NOT NULL
              AND unavailable_event_id IS NOT NULL
              AND recovered_event_id IS NOT NULL
              AND detected_at IS NOT NULL
            )
          )
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS broker_health_state`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_notification_outbox_event_type`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_notification_outbox_pending`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS notification_outbox`);
  }
}
