import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { buildRoutingKey, type EventEnvelope } from '@nexus/event-bus';
import {
  EXCHANGE_EVENTS,
  RabbitMQPublisher,
  toBrokerFailureReason,
  type BrokerAvailabilityGate,
} from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { EventLogService } from '../event-log/event-log.service.js';
import { BROKER_AVAILABILITY_GATE } from '../broker-health/broker-runtime.module.js';
import { BrokerMetricsService } from '../broker-health/broker-metrics.service.js';
import { NotificationOutboxService } from './notification-outbox.service.js';
import {
  isPermanentOutboxError,
  outboxMaxDrainPasses,
  outboxRelayBatchSize,
  outboxRelayIntervalMs,
  OUTBOX_STATUS,
} from './outbox.constants.js';

export type RelayRowOutcome =
  'PUBLISHED' | 'SKIPPED' | 'RETRY_LATER' | 'FAILED_PERMANENT';

export interface RelayDrainResult {
  readonly trigger: string;
  readonly paused: boolean;
  readonly passes: number;
  readonly published: number;
  readonly skipped: number;
  readonly retryLater: number;
  readonly failedPermanent: number;
}

const EMPTY_DRAIN: Omit<RelayDrainResult, 'trigger'> = {
  paused: false,
  passes: 0,
  published: 0,
  skipped: 0,
  retryLater: 0,
  failedPermanent: 0,
};

/**
 * Outbox relay of the Notification Service (NEB-77).
 *
 * Per-row cycle, exactly as the CLAUDE.md outbox rule requires:
 *   claim (SELECT ... FOR UPDATE SKIP LOCKED) -> publish (await the broker
 *   confirm) -> mark PUBLISHED + write the event_logs PUBLISH row, all inside
 *   ONE transaction. A row that fails rolls back only its own transaction, so a
 *   single bad row can never roll back or block the rest of the batch.
 *
 * Ordering: rows are drained oldest-first and published sequentially by a
 * single worker, which is what guarantees `MessageBrokerUnavailable` (written
 * when the outage was confirmed) leaves before `MessageBrokerRecovered`
 * (written when connectivity came back).
 *
 * Pausing: while the availability gate reports the broker down the relay does
 * nothing but count the skipped pass — rows simply stay PENDING. There is NO
 * attempt cap: a transient failure only bumps `attempts`, so an outage of any
 * length cannot cost an event. Only a permanent contract error parks a row as
 * FAILED for an operator.
 *
 * Delivery is at-least-once: if the transaction commit fails after the broker
 * already confirmed, the row stays PENDING and the event is published again.
 * Consumers deduplicate on (message_id, consumer_name).
 *
 * Scope: this relay serves `notification_outbox` only. It is NOT the NEB-63
 * relay and never touches another service's outbox table.
 */
@Injectable()
export class OutboxRelayService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutboxRelayService.name);
  private timer?: NodeJS.Timeout;
  private unsubscribeGate?: () => void;
  private draining = false;
  private pausedLogged = false;

  constructor(
    private readonly db: DataSource,
    private readonly outbox: NotificationOutboxService,
    private readonly publisher: RabbitMQPublisher,
    private readonly eventLogs: EventLogService,
    private readonly config: ConfigService,
    private readonly metrics: BrokerMetricsService,
    @Inject(BROKER_AVAILABILITY_GATE)
    private readonly gate: BrokerAvailabilityGate,
  ) {}

  onApplicationBootstrap(): void {
    this.start();
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  start(): void {
    if (this.timer) return;
    // Resume immediately when the broker comes back instead of waiting for the
    // next interval tick.
    this.unsubscribeGate = this.gate.onChange((available) => {
      if (available) void this.drain('broker-recovered');
    });
    const intervalMs = outboxRelayIntervalMs(this.config);
    this.timer = setInterval(() => {
      void this.drain('interval');
    }, intervalMs);
    // Never keep the process alive just for the relay tick.
    this.timer.unref?.();
    this.logger.log(`Outbox relay started (interval ${intervalMs} ms).`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.unsubscribeGate?.();
    this.unsubscribeGate = undefined;
  }

  /** Publishes everything currently pending; safe to call concurrently. */
  async drain(trigger: string): Promise<RelayDrainResult> {
    if (this.draining) {
      return { ...EMPTY_DRAIN, trigger, skipped: 0 };
    }
    if (!this.gate.isAvailable()) {
      this.metrics.recordRelayPausedByBroker();
      if (!this.pausedLogged) {
        this.pausedLogged = true;
        this.logger.warn(
          'Outbox relay paused: message broker unavailable; rows stay PENDING and are published after recovery.',
        );
      }
      return { ...EMPTY_DRAIN, trigger, paused: true };
    }
    this.pausedLogged = false;

    this.draining = true;
    const batch = outboxRelayBatchSize(this.config);
    const maxPasses = outboxMaxDrainPasses(this.config);
    const result = { ...EMPTY_DRAIN, trigger };
    try {
      while (result.passes < maxPasses) {
        result.passes += 1;
        const ids = await this.outbox.listPendingIds(batch);
        if (ids.length === 0) break;
        let progressed = 0;
        for (const id of ids) {
          // The broker may have gone down mid-batch: stop instead of failing
          // every remaining row one by one.
          if (!this.gate.isAvailable()) break;
          const outcome = await this.publishOne(id);
          if (outcome === 'PUBLISHED') {
            result.published += 1;
            progressed += 1;
          } else if (outcome === 'SKIPPED') {
            result.skipped += 1;
          } else if (outcome === 'FAILED_PERMANENT') {
            result.failedPermanent += 1;
            progressed += 1;
          } else {
            result.retryLater += 1;
          }
        }
        // Nothing could move (all rows transient-failed): leave them for the
        // next tick instead of hot-looping on the same batch.
        if (progressed === 0) break;
      }
      this.metrics.setOutboxPending(
        await this.outbox.countByStatus(OUTBOX_STATUS.PENDING),
      );
      if (result.published > 0 || result.failedPermanent > 0) {
        this.logger.log(
          `Outbox relay drained trigger=${trigger} published=${result.published} retryLater=${result.retryLater} failedPermanent=${result.failedPermanent} skipped=${result.skipped}`,
        );
      }
      return result;
    } catch (error) {
      // Listing or counting failed (database outage). Rows are untouched and
      // the next tick retries; nothing is lost.
      this.logger.error(
        `Outbox relay pass failed trigger=${trigger} reason=${toBrokerFailureReason(error, 'RELAY_PASS_FAILED')}`,
      );
      return result;
    } finally {
      this.draining = false;
    }
  }

  /**
   * Claims, publishes and marks ONE row in a single transaction.
   * Exported for tests.
   */
  async publishOne(id: string): Promise<RelayRowOutcome> {
    try {
      return await this.db.transaction(async (manager) => {
        const row = await this.outbox.lockPendingRow(id, manager);
        if (!row) return 'SKIPPED' as const;
        await this.publisher.publish(
          EXCHANGE_EVENTS,
          buildRoutingKey(row.domain, row.eventType),
          row.envelope as unknown as Record<string, unknown>,
        );
        await this.outbox.markPublished(row.id, manager);
        await this.eventLogs.recordPublishInTransaction(
          manager,
          row.envelope as EventEnvelope,
        );
        this.metrics.recordOutboxPublished();
        this.logger.log(
          `Outbox event published eventId=${row.eventId} eventType=${row.eventType} routingKey=${buildRoutingKey(row.domain, row.eventType)} attempt=${row.attempts + 1}`,
        );
        return 'PUBLISHED' as const;
      });
    } catch (error) {
      const code = publishFailureCode(error);
      if (isPermanentOutboxError(code)) {
        await this.safeMark(
          () => this.outbox.markFailedPermanent(id, code),
          id,
          'markFailedPermanent',
        );
        this.metrics.recordOutboxPermanentFailure();
        return 'FAILED_PERMANENT';
      }
      await this.safeMark(
        () => this.outbox.recordTransientFailure(id, code),
        id,
        'recordTransientFailure',
      );
      this.metrics.recordOutboxTransientFailure();
      this.logger.warn(
        `Outbox publish failed (row stays PENDING, will be retried) id=${id} reason=${code}`,
      );
      return 'RETRY_LATER';
    }
  }

  private async safeMark(
    write: () => Promise<void>,
    id: string,
    what: string,
  ): Promise<void> {
    try {
      await write();
    } catch (error) {
      // The counter write itself failed (database down). The row is untouched
      // and will be retried; only the bookkeeping is missing.
      this.logger.error(
        `Outbox ${what} bookkeeping failed id=${id} reason=${toBrokerFailureReason(error, 'DB_WRITE_FAILED')}`,
      );
    }
  }
}

/**
 * Short, safe reason code for a publish failure: the event-bus `errorCode` when
 * it carries one, otherwise a code derived from the driver error's `code`/`name`.
 * Never the raw message (it can embed host, vhost or credentials).
 */
export function publishFailureCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { errorCode?: unknown }).errorCode;
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code)) {
      return code;
    }
  }
  return toBrokerFailureReason(error, 'PUBLISH_FAILED');
}
