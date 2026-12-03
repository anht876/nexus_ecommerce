import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import {
  buildRoutingKey,
  defaultEventRegistry,
  producerDomain,
} from '@nexus/event-bus';
import { RabbitmqClient } from './rabbitmq.client.js';

const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 15;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 60_000;
const FAILURE_LOG_INTERVAL_MS = 60_000;

class PermanentOutboxError extends Error {}

interface ClaimedRow {
  id: string;
  event_id: string;
  event_type: string;
  event_version: number;
  trace_id: string | null;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  occurred_at: string | Date;
  attempts: number;
}

interface RunResult {
  claimed: number;
  published: number;
  failed: number;
}

/**
 * NEX-CAT-07 — Transactional-outbox publisher for the Catalog service.
 *
 * Every tick:
 *   1. Claims a batch of pending rows via `FOR UPDATE SKIP LOCKED`
 *      (concurrent replicas cannot claim the same row).
 *   2. Publishes each row's envelope via RabbitMQ with publisher confirm.
 *   3. Marks successfully published rows, or records last_error for retries.
 *
 * Retries use exponential backoff (5s, 10s, 20s, 40s, 60s capped). Rows that
 * exceed MAX_ATTEMPTS are left in the table with a last_error for ops review.
 *
 * Delivery semantics: at-least-once. Consumers MUST dedupe by envelope.eventId.
 * Ordering: consumers that need ordering should compare envelope.timestamp and
 * ignore stale (out-of-order) events for the same aggregateId.
 */
@Injectable()
export class OutboxPublisherService {
  private readonly logger = new Logger(OutboxPublisherService.name);
  private running = false;
  private lastFailureFingerprint = '';
  private lastFailureLogAt = 0;
  private suppressedFailureCount = 0;
  private lastTickErrorFingerprint = '';
  private lastTickErrorLogAt = 0;
  private suppressedTickErrorCount = 0;

  constructor(
    private readonly db: DataSource,
    private readonly rabbit: RabbitmqClient,
  ) {}

  @Cron('*/5 * * * * *', { name: 'catalog-outbox-publisher' })
  async tick(): Promise<RunResult> {
    if (this.running) {
      return { claimed: 0, published: 0, failed: 0 };
    }
    this.running = true;
    try {
      const result = await this.runOnce();
      this.lastTickErrorFingerprint = '';
      this.lastTickErrorLogAt = 0;
      this.suppressedTickErrorCount = 0;
      return result;
    } catch (error) {
      this.logTickFailure(error as Error);
      return { claimed: 0, published: 0, failed: 0 };
    } finally {
      this.running = false;
    }
  }

  async runOnce(): Promise<RunResult> {
    if (!this.rabbit.isReady()) {
      try {
        await this.rabbit.connect();
      } catch {
        // No broker => no work; next tick will try again.
        return { claimed: 0, published: 0, failed: 0 };
      }
    }

    const claimed = await this.claimBatch();
    if (claimed.length === 0) {
      return { claimed: 0, published: 0, failed: 0 };
    }

    const published: string[] = [];
    const failures: Array<{
      id: string;
      error: string;
      permanent: boolean;
    }> = [];

    for (const row of claimed) {
      try {
        const envelope = this.buildEnvelope(row);
        const routingKey = buildRoutingKey(
          producerDomain('catalog-service'),
          row.event_type,
        );
        await this.rabbit.publish({
          routingKey,
          body: Buffer.from(JSON.stringify(envelope), 'utf8'),
          eventId: row.event_id,
          eventType: row.event_type,
        });
        published.push(row.id);
      } catch (error) {
        failures.push({
          id: row.id,
          error: (error as Error).message,
          permanent: error instanceof PermanentOutboxError,
        });
      }
    }

    if (published.length > 0) {
      await this.db.query(
        `UPDATE catalog.outbox_events
         SET published_at = NOW()
         WHERE id = ANY($1::uuid[])`,
        [published],
      );
    }

    for (const failure of failures) {
      await this.db.query(
        `UPDATE catalog.outbox_events
         SET last_error = $2,
             attempts = CASE WHEN $3 THEN $4 ELSE attempts END
         WHERE id = $1`,
        [
          failure.id,
          failure.error.slice(0, 2000),
          failure.permanent,
          MAX_ATTEMPTS,
        ],
      );
    }

    if (failures.length > 0) {
      await this.logFailures(published.length, failures);
    } else if (published.length > 0) {
      this.lastFailureFingerprint = '';
      this.lastFailureLogAt = 0;
      this.suppressedFailureCount = 0;
    }

    return {
      claimed: claimed.length,
      published: published.length,
      failed: failures.length,
    };
  }

  private async claimBatch(): Promise<ClaimedRow[]> {
    // Exponential backoff: 5s (retry #1), 10s (retry #2), 20s, 40s, 60s capped.
    // attempts=0 rows bypass the backoff gate (last_attempt_at IS NULL).
    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT e.id, e.event_id, e.event_type, e.event_version, e.trace_id,
                e.aggregate_type, e.aggregate_id, e.payload, e.occurred_at,
                e.attempts
         FROM catalog.outbox_events AS e
         WHERE e.published_at IS NULL
           AND e.attempts < $1
           AND (
             e.last_attempt_at IS NULL
             OR e.last_attempt_at <= NOW() - (
               LEAST(
                 POWER(2, GREATEST(e.attempts - 1, 0))::numeric * $2::numeric,
                 $3::numeric
               ) * INTERVAL '1 millisecond'
             )
           )
         ORDER BY e.occurred_at ASC
         LIMIT $4
         FOR UPDATE OF e SKIP LOCKED`,
        [MAX_ATTEMPTS, BASE_BACKOFF_MS, MAX_BACKOFF_MS, BATCH_SIZE],
      )) as ClaimedRow[];

      if (rows.length === 0) return [];

      const ids = rows.map((row) => row.id);
      await manager.query(
        `UPDATE catalog.outbox_events
         SET attempts = attempts + 1,
             last_attempt_at = NOW()
         WHERE id = ANY($1::uuid[])`,
        [ids],
      );

      return rows.map((row) => ({ ...row, attempts: row.attempts + 1 }));
    });
  }

  private buildEnvelope(row: ClaimedRow) {
    if (
      typeof row.event_id !== 'string' ||
      row.event_id.length === 0 ||
      typeof row.event_type !== 'string' ||
      row.event_type.length === 0 ||
      !Number.isInteger(row.event_version) ||
      row.event_version < 1
    ) {
      throw new PermanentOutboxError(
        `Outbox row ${row.id ?? '(missing id)'} has invalid event metadata (id=${String(row.event_id)}, type=${String(row.event_type)}, version=${String(row.event_version)}; columns=${Object.keys(row).join(',')}). Row parked for manual review.`,
      );
    }

    const definition = defaultEventRegistry.get(
      row.event_type,
      row.event_version,
    );
    if (!definition) {
      throw new PermanentOutboxError(
        `Outbox row ${row.id} references unregistered event "${row.event_type}" v${row.event_version}. Row parked for manual review; register it in @nexus/event-bus if this event is valid.`,
      );
    }

    const occurredAtDate =
      row.occurred_at instanceof Date
        ? row.occurred_at
        : new Date(row.occurred_at);
    if (Number.isNaN(occurredAtDate.getTime())) {
      throw new PermanentOutboxError(
        `Outbox row ${row.id} has an invalid occurred_at timestamp. Row parked for manual review.`,
      );
    }
    const occurredAt = occurredAtDate.toISOString();

    return {
      eventId: row.event_id,
      eventType: row.event_type,
      eventVersion: row.event_version,
      producer: 'catalog-service',
      timestamp: occurredAt,
      traceId: row.trace_id ?? row.event_id,
      payload: row.payload,
    };
  }

  private async logFailures(
    publishedCount: number,
    failures: Array<{ id: string; error: string; permanent: boolean }>,
  ): Promise<void> {
    const fingerprint = failures
      .map((failure) => failure.error)
      .sort()
      .join('|');
    const now = Date.now();
    if (
      fingerprint === this.lastFailureFingerprint &&
      now - this.lastFailureLogAt < FAILURE_LOG_INTERVAL_MS
    ) {
      this.suppressedFailureCount += failures.length;
      return;
    }

    const suppressed = this.suppressedFailureCount;
    this.suppressedFailureCount = 0;
    this.lastFailureFingerprint = fingerprint;
    this.lastFailureLogAt = now;

    let database = 'unknown database';
    try {
      const [identity] = (await this.db.query(
        'SELECT current_database() AS database, inet_server_addr()::text AS host, inet_server_port() AS port',
      )) as Array<{
        database: string;
        host: string | null;
        port: number | null;
      }>;
      if (identity) {
        database = `${identity.database}@${identity.host ?? 'local'}:${identity.port ?? 'default'}`;
      }
    } catch {
      // Keep the outbox failure visible even if the diagnostic query fails.
    }

    const permanentCount = failures.filter(
      (failure) => failure.permanent,
    ).length;
    const firstFailure = failures[0];
    const repeatSummary = suppressed
      ? `; suppressed ${suppressed} identical repeat(s) since the previous warning`
      : '';
    this.logger.warn(
      `Outbox publish on ${database}: ${publishedCount} OK, ${failures.length} failed (${permanentCount} permanent). First: ${firstFailure.error}${repeatSummary}`,
    );
  }

  private logTickFailure(error: Error): void {
    const fingerprint = error.message;
    const now = Date.now();
    if (
      fingerprint === this.lastTickErrorFingerprint &&
      now - this.lastTickErrorLogAt < FAILURE_LOG_INTERVAL_MS
    ) {
      this.suppressedTickErrorCount += 1;
      return;
    }

    const repeatSummary = this.suppressedTickErrorCount
      ? `; suppressed ${this.suppressedTickErrorCount} identical repeat(s)`
      : '';
    this.lastTickErrorFingerprint = fingerprint;
    this.lastTickErrorLogAt = now;
    this.suppressedTickErrorCount = 0;
    this.logger.error(
      `Outbox publisher tick failed: ${fingerprint}${repeatSummary}`,
      error.stack,
    );
  }
}
