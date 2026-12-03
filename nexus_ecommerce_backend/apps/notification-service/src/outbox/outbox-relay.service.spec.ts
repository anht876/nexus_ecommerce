import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import { DefaultBrokerAvailabilityGate } from '@nexus/rabbitmq';
import type { DataSource, EntityManager } from 'typeorm';
import type { EventLogService } from '../event-log/event-log.service.js';
import { BrokerMetricsService } from '../broker-health/broker-metrics.service.js';
import type { NotificationOutboxService } from './notification-outbox.service.js';
import {
  OutboxRelayService,
  publishFailureCode,
} from './outbox-relay.service.js';
import { OUTBOX_STATUS } from './outbox.constants.js';

function envelope(eventType: string, eventId: string): EventEnvelope {
  return {
    eventId,
    eventType,
    eventVersion: 1,
    producer: 'notification-service',
    timestamp: '2026-11-07T08:00:00.000Z',
    traceId: 'trace-1',
    payload: { brokerId: 'rabbitmq', serviceId: 'notification-service' },
  } as EventEnvelope;
}

interface Row {
  id: string;
  eventId: string;
  eventType: string;
  domain: string;
  envelope: EventEnvelope;
  attempts: number;
}

function row(id: string, eventType: string, domain: string): Row {
  return {
    id,
    eventId: id,
    eventType,
    domain,
    envelope: envelope(eventType, id),
    attempts: 0,
  };
}

interface Harness {
  relay: OutboxRelayService;
  gate: DefaultBrokerAvailabilityGate;
  metrics: BrokerMetricsService;
  order: string[];
  publish: ReturnType<typeof vi.fn>;
  listPendingIds: ReturnType<typeof vi.fn>;
  lockPendingRow: ReturnType<typeof vi.fn>;
  markPublished: ReturnType<typeof vi.fn>;
  recordTransientFailure: ReturnType<typeof vi.fn>;
  markFailedPermanent: ReturnType<typeof vi.fn>;
  countByStatus: ReturnType<typeof vi.fn>;
  recordPublishInTransaction: ReturnType<typeof vi.fn>;
  transaction: ReturnType<typeof vi.fn>;
}

function build(
  options: {
    rows?: Row[];
    publishError?: { code?: string; message?: string } | null;
    env?: Record<string, string>;
  } = {},
): Harness {
  const rows = options.rows ?? [];
  const order: string[] = [];
  const byId = new Map(rows.map((item) => [item.id, item]));
  const locked = new Set<string>();

  const publish = vi.fn(async (exchange: string, routingKey: string) => {
    order.push(`publish:${routingKey}`);
    if (options.publishError) {
      const error = new Error(
        options.publishError.message ?? 'boom',
      ) as Error & {
        code?: string;
        errorCode?: string;
      };
      if (options.publishError.code)
        error.errorCode = options.publishError.code;
      throw error;
    }
  });
  const listPendingIds = vi.fn(async (limit: number) =>
    rows
      .map((item) => item.id)
      .filter((id) => !locked.has(id))
      .slice(0, limit),
  );
  const lockPendingRow = vi.fn(async (id: string) => byId.get(id) ?? null);
  const markPublished = vi.fn(async (id: string) => {
    locked.add(id);
    order.push(`mark:${id}`);
  });
  const recordTransientFailure = vi.fn(async (id: string, reason: string) => {
    order.push(`transient:${id}:${reason}`);
  });
  const markFailedPermanent = vi.fn(async (id: string, reason: string) => {
    locked.add(id);
    order.push(`permanent:${id}:${reason}`);
  });
  const countByStatus = vi.fn(async () => rows.length - locked.size);
  const recordPublishInTransaction = vi.fn(
    async (_m: unknown, e: EventEnvelope) => {
      order.push(`log:${e.eventId}`);
      return { created: true };
    },
  );

  const manager = { query: vi.fn() } as unknown as EntityManager;
  const transaction = vi.fn(
    async (work: (m: EntityManager) => Promise<unknown>) => work(manager),
  );
  const db = { transaction } as unknown as DataSource;

  const envMap: Record<string, string> = {
    OUTBOX_RELAY_INTERVAL_MS: '1000',
    OUTBOX_RELAY_BATCH_SIZE: '10',
    OUTBOX_RELAY_MAX_DRAIN_PASSES: '3',
    ...options.env,
  };
  const config = {
    get: (key: string) => envMap[key],
  } as unknown as ConfigService;

  const outbox = {
    listPendingIds,
    lockPendingRow,
    markPublished,
    recordTransientFailure,
    markFailedPermanent,
    countByStatus,
  } as unknown as NotificationOutboxService;
  const eventLogs = {
    recordPublishInTransaction,
  } as unknown as EventLogService;
  const metrics = new BrokerMetricsService();
  const gate = new DefaultBrokerAvailabilityGate(true);
  const relay = new OutboxRelayService(
    db,
    outbox,
    { publish } as unknown as never,
    eventLogs,
    config,
    metrics,
    gate,
  );
  return {
    relay,
    gate,
    metrics,
    order,
    publish,
    listPendingIds,
    lockPendingRow,
    markPublished,
    recordTransientFailure,
    markFailedPermanent,
    countByStatus,
    recordPublishInTransaction,
    transaction,
  };
}

describe('OutboxRelayService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('publishes oldest first and writes the PUBLISH log inside the same transaction', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'MessageBrokerUnavailable',
          'system',
        ),
        row(
          '22222222-2222-4222-8222-222222222222',
          'MessageBrokerRecovered',
          'system',
        ),
      ],
    });

    const result = await harness.relay.drain('test');

    expect(result.published).toBe(2);
    expect(result.paused).toBe(false);
    // The Unavailable event of an outage always leaves before the Recovered one.
    expect(harness.order).toEqual([
      'publish:system.MessageBrokerUnavailable',
      'mark:11111111-1111-4111-8111-111111111111',
      'log:11111111-1111-4111-8111-111111111111',
      'publish:system.MessageBrokerRecovered',
      'mark:22222222-2222-4222-8222-222222222222',
      'log:22222222-2222-4222-8222-222222222222',
    ]);
    // Claim, publish, mark and log all happen in ONE transaction per row.
    expect(harness.transaction).toHaveBeenCalledTimes(2);
    expect(harness.recordPublishInTransaction).toHaveBeenCalledTimes(2);
    expect(harness.metrics.snapshot().retries.outboxPublished).toBe(2);
  });

  it('does nothing while the broker is unavailable and counts the paused pass', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
      ],
    });
    harness.gate.setAvailable(false);

    const result = await harness.relay.drain('test');

    expect(result.paused).toBe(true);
    expect(harness.publish).not.toHaveBeenCalled();
    expect(harness.listPendingIds).not.toHaveBeenCalled();
    expect(harness.metrics.snapshot().retries.relayPassesPausedByBroker).toBe(
      1,
    );
  });

  it('stops mid-batch when the broker goes down while draining', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
        row(
          '22222222-2222-4222-8222-222222222222',
          'NotificationSent',
          'notification',
        ),
      ],
    });
    harness.publish.mockImplementationOnce(async () => {
      harness.gate.setAvailable(false);
    });

    const result = await harness.relay.drain('test');
    expect(result.published).toBe(1);
    expect(harness.publish).toHaveBeenCalledTimes(1);
  });

  it('keeps a row PENDING on a transient publish failure (no attempt cap)', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
      ],
      publishError: { code: 'CONNECTION_CLOSED', message: 'channel closed' },
    });

    const result = await harness.relay.drain('test');

    expect(result.retryLater).toBe(1);
    expect(result.published).toBe(0);
    expect(harness.markPublished).not.toHaveBeenCalled();
    expect(harness.recordTransientFailure).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      'CONNECTION_CLOSED',
    );
    // The PUBLISH log is only written after a confirmed publish.
    expect(harness.recordPublishInTransaction).not.toHaveBeenCalled();
    expect(harness.metrics.snapshot().retries.outboxTransientFailures).toBe(1);
  });

  it('parks a row as FAILED on a permanent contract error', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
      ],
      publishError: { code: 'UNKNOWN_EVENT_TYPE', message: 'unknown' },
    });

    const result = await harness.relay.drain('test');

    expect(result.failedPermanent).toBe(1);
    expect(harness.markFailedPermanent).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      'UNKNOWN_EVENT_TYPE',
    );
    expect(harness.metrics.snapshot().retries.outboxPermanentFailures).toBe(1);
  });

  it('skips a row another relay instance already claimed', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
      ],
    });
    harness.lockPendingRow.mockResolvedValue(null);

    const result = await harness.relay.drain('test');
    expect(result.skipped).toBe(1);
    expect(harness.publish).not.toHaveBeenCalled();
  });

  it('does not hot-loop when no row can move', async () => {
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
      ],
      publishError: { code: 'CONNECTION_CLOSED' },
    });

    await harness.relay.drain('test');
    // One pass only: the same failing row must not be retried in a tight loop.
    expect(harness.listPendingIds).toHaveBeenCalledTimes(1);
  });

  it('drains on the interval and immediately when the broker recovers', async () => {
    vi.useFakeTimers();
    const harness = build({
      rows: [
        row(
          '11111111-1111-4111-8111-111111111111',
          'NotificationSent',
          'notification',
        ),
      ],
      env: { OUTBOX_RELAY_INTERVAL_MS: '1000' },
    });
    harness.gate.setAvailable(false);
    harness.relay.start();

    await vi.advanceTimersByTimeAsync(1000);
    expect(harness.listPendingIds).not.toHaveBeenCalled();

    // Reopening the gate triggers a drain without waiting for the next tick.
    harness.gate.setAvailable(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(harness.listPendingIds).toHaveBeenCalled();

    harness.relay.stop();
    const callsAfterStop = harness.listPendingIds.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(harness.listPendingIds).toHaveBeenCalledTimes(callsAfterStop);
  });

  it('survives a listing failure and leaves every row untouched', async () => {
    const harness = build({ rows: [] });
    harness.listPendingIds.mockRejectedValue(new Error('db down'));

    const result = await harness.relay.drain('test');
    expect(result.published).toBe(0);
    expect(harness.markFailedPermanent).not.toHaveBeenCalled();
  });
});

describe('publishFailureCode', () => {
  it('prefers an event-bus errorCode and never returns a raw message', () => {
    const withCode = Object.assign(
      new Error('connect ECONNREFUSED 10.0.0.5:5672'),
      {
        errorCode: 'INVALID_EVENT_PAYLOAD',
      },
    );
    expect(publishFailureCode(withCode)).toBe('INVALID_EVENT_PAYLOAD');

    const driverError = Object.assign(new Error('amqp://user:secret@host'), {
      code: 'ECONNREFUSED',
    });
    expect(publishFailureCode(driverError)).toBe('ECONNREFUSED');

    expect(publishFailureCode(new Error('something secret'))).toBe(
      'PUBLISH_FAILED',
    );
    expect(publishFailureCode('plain string')).toBe('PUBLISH_FAILED');
  });
});

describe('outbox status vocabulary', () => {
  it('keeps the three statuses the migration CHECK allows', () => {
    expect(Object.values(OUTBOX_STATUS).sort()).toEqual([
      'FAILED',
      'PENDING',
      'PUBLISHED',
    ]);
  });
});
