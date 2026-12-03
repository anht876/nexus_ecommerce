import { Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { BrokerHealthState } from '@nexus/rabbitmq';

export interface PersistedBrokerState {
  brokerId: string;
  serviceId: string;
  state: BrokerHealthState;
  outageId: string | null;
  /** envelope eventId used for this outage's MessageBrokerUnavailable. */
  unavailableEventId: string | null;
  /** envelope eventId reserved for this outage's MessageBrokerRecovered. */
  recoveredEventId: string | null;
  detectedAt: Date | null;
  consecutiveFailures: number;
  lastReason: string | null;
  lastCheckAt: Date | null;
}

interface DbRow {
  broker_id: string;
  service_id: string;
  state: BrokerHealthState;
  outage_id: string | null;
  unavailable_event_id: string | null;
  recovered_event_id: string | null;
  detected_at: Date | null;
  consecutive_failures: number;
  last_reason: string | null;
  last_check_at: Date | null;
}

const SELECT_COLUMNS = `broker_id, service_id, state, outage_id,
       unavailable_event_id, recovered_event_id, detected_at,
       consecutive_failures, last_reason, last_check_at`;

function toPersisted(row: DbRow): PersistedBrokerState {
  return {
    brokerId: row.broker_id,
    serviceId: row.service_id,
    state: row.state,
    outageId: row.outage_id,
    unavailableEventId: row.unavailable_event_id,
    recoveredEventId: row.recovered_event_id,
    detectedAt: row.detected_at,
    consecutiveFailures: row.consecutive_failures,
    lastReason: row.last_reason,
    lastCheckAt: row.last_check_at,
  };
}

export interface OpenOutageParams {
  brokerId: string;
  serviceId: string;
  outageId: string;
  unavailableEventId: string;
  recoveredEventId: string;
  detectedAt: Date;
  reason: string;
  consecutiveFailures: number;
}

/**
 * Durable broker-health state (NEB-77).
 *
 * Why this is in the database and not in memory: a restart during an outage must
 * not produce a SECOND MessageBrokerUnavailable for the same outage, and must
 * not lose the matching MessageBrokerRecovered. The row therefore carries the
 * outage identity (`outage_id`) and the two envelope eventIds generated when the
 * outage was confirmed; re-enqueueing after a restart collides with
 * `uq_notification_outbox_event` instead of duplicating an event, and the
 * recovery still reports the outage length measured from `detected_at`.
 *
 * Every writer takes the row `FOR UPDATE` so the state change and the outbox
 * enqueue commit atomically in the caller's transaction.
 */
@Injectable()
export class BrokerHealthStateRepository {
  private readonly logger = new Logger(BrokerHealthStateRepository.name);

  // DataSource must be a value import: emitDecoratorMetadata needs the runtime
  // class for NestJS constructor injection.
  constructor(private readonly db: DataSource) {}

  async read(brokerId: string): Promise<PersistedBrokerState | null> {
    const rows = (await this.db.query(
      `SELECT ${SELECT_COLUMNS} FROM broker_health_state WHERE broker_id = $1`,
      [brokerId],
    )) as DbRow[];
    return rows.length > 0 ? toPersisted(rows[0]) : null;
  }

  private async lock(
    brokerId: string,
    manager: EntityManager,
  ): Promise<PersistedBrokerState | null> {
    const rows = (await manager.query(
      `SELECT ${SELECT_COLUMNS} FROM broker_health_state
        WHERE broker_id = $1 FOR UPDATE`,
      [brokerId],
    )) as DbRow[];
    return rows.length > 0 ? toPersisted(rows[0]) : null;
  }

  /**
   * Records a confirmed outage. Idempotent per outage: when the stored state is
   * already UNAVAILABLE the existing identity is returned unchanged and nothing
   * is written except the check bookkeeping, so a restart (or a second
   * transition for the same outage) cannot duplicate the event.
   */
  async openOutage(
    params: OpenOutageParams,
    manager: EntityManager,
  ): Promise<{ opened: boolean; state: PersistedBrokerState }> {
    const existing = await this.lock(params.brokerId, manager);
    if (existing && existing.state === 'UNAVAILABLE') {
      await this.touchCheck(
        params.brokerId,
        params.serviceId,
        params.reason,
        params.consecutiveFailures,
        manager,
      );
      this.logger.warn(
        `Outage already persisted for broker=${params.brokerId} outageId=${existing.outageId}; not recording a second MessageBrokerUnavailable.`,
      );
      return { opened: false, state: existing };
    }

    // RETURNING keeps this a single statement: the caller needs the persisted
    // identity (which may be the pre-existing one when a restart races an
    // outage) to enqueue the event with the right eventId.
    const rows = (await manager.query(
      `INSERT INTO broker_health_state
         (broker_id, service_id, state, outage_id, unavailable_event_id,
          recovered_event_id, detected_at, consecutive_failures, last_reason,
          last_check_at, updated_at)
       VALUES ($1, $2, 'UNAVAILABLE', $3, $4, $5, $6, $7, $8, $6, now())
       ON CONFLICT (broker_id) DO UPDATE SET
         service_id = EXCLUDED.service_id,
         state = 'UNAVAILABLE',
         outage_id = EXCLUDED.outage_id,
         unavailable_event_id = EXCLUDED.unavailable_event_id,
         recovered_event_id = EXCLUDED.recovered_event_id,
         detected_at = EXCLUDED.detected_at,
         consecutive_failures = EXCLUDED.consecutive_failures,
         last_reason = EXCLUDED.last_reason,
         last_check_at = EXCLUDED.last_check_at,
         updated_at = now()
       RETURNING ${SELECT_COLUMNS}`,
      [
        params.brokerId,
        params.serviceId,
        params.outageId,
        params.unavailableEventId,
        params.recoveredEventId,
        params.detectedAt,
        params.consecutiveFailures,
        params.reason,
      ],
    )) as DbRow[];
    if (rows.length === 0) {
      // Cannot happen: the upsert above always affects one row.
      throw new Error(`broker_health_state row missing for ${params.brokerId}`);
    }
    return { opened: true, state: toPersisted(rows[0]) };
  }

  /**
   * Clears an outage. Returns closed=false when no outage was open, which is
   * what makes a duplicated recovery (e.g. a retry after a failed commit) emit
   * at most one MessageBrokerRecovered.
   */
  async closeOutage(
    brokerId: string,
    serviceId: string,
    manager: EntityManager,
  ): Promise<{ closed: boolean; state: PersistedBrokerState | null }> {
    const existing = await this.lock(brokerId, manager);
    if (!existing || existing.state === 'AVAILABLE') {
      return { closed: false, state: existing };
    }
    await manager.query(
      `UPDATE broker_health_state
          SET state = 'AVAILABLE', outage_id = NULL,
              unavailable_event_id = NULL, recovered_event_id = NULL,
              detected_at = NULL, consecutive_failures = 0, last_reason = NULL,
              last_check_at = now(), updated_at = now(), service_id = $2
        WHERE broker_id = $1`,
      [brokerId, serviceId],
    );
    return { closed: true, state: existing };
  }

  /**
   * Bookkeeping for one health check (no state transition). Creates the row on
   * first use so a healthy service still reports a persisted state.
   */
  async recordCheck(params: {
    brokerId: string;
    serviceId: string;
    ok: boolean;
    reason: string | null;
    consecutiveFailures: number;
  }): Promise<void> {
    await this.touchCheck(
      params.brokerId,
      params.serviceId,
      params.ok ? null : params.reason,
      params.consecutiveFailures,
    );
  }

  private async touchCheck(
    brokerId: string,
    serviceId: string,
    reason: string | null,
    consecutiveFailures: number,
    manager?: EntityManager,
  ): Promise<void> {
    // Both DataSource and EntityManager expose query().
    const runner: {
      query: (sql: string, params?: unknown[]) => Promise<unknown>;
    } = manager ?? this.db;
    await runner.query(
      `INSERT INTO broker_health_state
         (broker_id, service_id, state, consecutive_failures, last_reason,
          last_check_at, updated_at)
       VALUES ($1, $2, 'AVAILABLE', $3, $4, now(), now())
       ON CONFLICT (broker_id) DO UPDATE SET
         service_id = EXCLUDED.service_id,
         consecutive_failures = EXCLUDED.consecutive_failures,
         last_reason = EXCLUDED.last_reason,
         last_check_at = now(),
         updated_at = now()`,
      [brokerId, serviceId, consecutiveFailures, reason],
    );
  }
}
