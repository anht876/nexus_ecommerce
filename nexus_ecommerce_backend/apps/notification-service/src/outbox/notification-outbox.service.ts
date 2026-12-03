import { Injectable, Logger } from '@nestjs/common';
import type { EventEnvelope } from '@nexus/event-bus';
import { DataSource, type EntityManager } from 'typeorm';
import {
  OUTBOX_LAST_ERROR_MAX_LENGTH,
  OUTBOX_STATUS,
  type OutboxStatus,
} from './outbox.constants.js';
import { resolveEventDomain } from './event-domain.js';

export interface OutboxRow {
  id: string;
  eventId: string;
  eventType: string;
  eventVersion: number;
  domain: string;
  envelope: EventEnvelope;
  status: OutboxStatus;
  attempts: number;
  createdAt: Date;
}

interface OutboxDbRow {
  id: string;
  event_id: string;
  event_type: string;
  event_version: number;
  domain: string;
  envelope: EventEnvelope;
  status: OutboxStatus;
  attempts: number;
  created_at: Date;
}

function toOutboxRow(row: OutboxDbRow): OutboxRow {
  return {
    id: row.id,
    eventId: row.event_id,
    eventType: row.event_type,
    eventVersion: row.event_version,
    domain: row.domain,
    envelope: row.envelope,
    status: row.status,
    attempts: row.attempts,
    createdAt: row.created_at,
  };
}

/** Truncates a reason code to the column width; never stores a message. */
export function toOutboxReasonCode(code: string): string {
  return code.slice(0, OUTBOX_LAST_ERROR_MAX_LENGTH);
}

/**
 * Notification Service outbox store (NEB-77).
 *
 * Contract (CLAUDE.md outbox rule):
 * - `enqueue` is called inside the SAME database transaction as the state
 *   change that produced the event, so a committed change always has its event
 *   queued and a rolled-back change never does.
 * - `lockPendingRow` claims one row `FOR UPDATE SKIP LOCKED`; the caller
 *   publishes and marks it inside that same transaction. Concurrent relays
 *   therefore never publish the same row twice, and one row failing rolls back
 *   only its own transaction, never the batch.
 * - A transient publish failure only bumps `attempts` and keeps the row
 *   PENDING. There is deliberately NO attempt cap.
 *
 * This table belongs to notification-service only. It is not a shared relay and
 * does not replace the (still unimplemented, NEB-63) outbox relays of the other
 * services; those own their own databases.
 */
@Injectable()
export class NotificationOutboxService {
  private readonly logger = new Logger(NotificationOutboxService.name);

  // DataSource must be a value import: emitDecoratorMetadata needs the runtime
  // class for NestJS constructor injection.
  constructor(private readonly db: DataSource) {}

  /**
   * Idempotent enqueue. `manager` is the caller's transaction so the event is
   * written atomically with the state change; without it the insert runs on its
   * own connection (used by the broker-health transitions, which have no other
   * state to change).
   *
   * Returns enqueued=false when a row for this eventId already exists — the
   * caller must then NOT treat it as an error (restart during an outage).
   */
  async enqueue(
    envelope: EventEnvelope,
    manager?: EntityManager,
  ): Promise<{ enqueued: boolean }> {
    const domain = resolveEventDomain(
      envelope.eventType,
      envelope.eventVersion,
    );
    // Both DataSource and EntityManager expose query().
    const runner: {
      query: (sql: string, params?: unknown[]) => Promise<unknown>;
    } = manager ?? this.db;
    const rows = (await runner.query(
      `INSERT INTO notification_outbox
         (event_id, event_type, event_version, domain, envelope, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING id`,
      [
        envelope.eventId,
        envelope.eventType,
        envelope.eventVersion,
        domain,
        JSON.stringify(envelope),
        OUTBOX_STATUS.PENDING,
      ],
    )) as unknown[];
    return { enqueued: rows.length > 0 };
  }

  /** Oldest-first ids of rows still waiting to be published. */
  async listPendingIds(limit: number): Promise<string[]> {
    const rows = (await this.db.query(
      `SELECT id FROM notification_outbox
        WHERE status = $1
        ORDER BY created_at ASC, id ASC
        LIMIT $2`,
      [OUTBOX_STATUS.PENDING, limit],
    )) as Array<{ id: string }>;
    return rows.map((row) => row.id);
  }

  /**
   * Claims one row for publishing inside the caller's transaction.
   * Returns null when the row is gone, already published, or claimed by another
   * relay instance (SKIP LOCKED).
   */
  async lockPendingRow(
    id: string,
    manager: EntityManager,
  ): Promise<OutboxRow | null> {
    const rows = (await manager.query(
      `SELECT id, event_id, event_type, event_version, domain, envelope,
              status, attempts, created_at
         FROM notification_outbox
        WHERE id = $1 AND status = $2
        FOR UPDATE SKIP LOCKED`,
      [id, OUTBOX_STATUS.PENDING],
    )) as OutboxDbRow[];
    return rows.length > 0 ? toOutboxRow(rows[0]) : null;
  }

  /** Marks the row published; must run in the same transaction as the publish. */
  async markPublished(id: string, manager: EntityManager): Promise<void> {
    await manager.query(
      `UPDATE notification_outbox
          SET status = $2, published_at = now(), attempts = attempts + 1,
              last_error = NULL
        WHERE id = $1`,
      [id, OUTBOX_STATUS.PUBLISHED],
    );
  }

  /**
   * Records a transient publish failure: the row STAYS PENDING and is retried on
   * the next pass. Runs outside the failed transaction.
   */
  async recordTransientFailure(id: string, reasonCode: string): Promise<void> {
    await this.db.query(
      `UPDATE notification_outbox
          SET attempts = attempts + 1, last_error = $2
        WHERE id = $1 AND status = $3`,
      [id, toOutboxReasonCode(reasonCode), OUTBOX_STATUS.PENDING],
    );
  }

  /** Parks a row that can never be published (contract error). */
  async markFailedPermanent(id: string, reasonCode: string): Promise<void> {
    await this.db.query(
      `UPDATE notification_outbox
          SET status = $2, attempts = attempts + 1, last_error = $3
        WHERE id = $1`,
      [id, OUTBOX_STATUS.FAILED, toOutboxReasonCode(reasonCode)],
    );
    this.logger.error(
      `Outbox row parked as FAILED (permanent publish error) id=${id} reason=${toOutboxReasonCode(reasonCode)}`,
    );
  }

  async countByStatus(status: OutboxStatus): Promise<number> {
    const rows = (await this.db.query(
      `SELECT COUNT(*)::int AS count FROM notification_outbox WHERE status = $1`,
      [status],
    )) as Array<{ count: number }>;
    return rows[0]?.count ?? 0;
  }
}
