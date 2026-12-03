import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import { DefaultBrokerAvailabilityGate } from '@nexus/rabbitmq';
import type { DataSource } from 'typeorm';
import type { NotificationConsumerService } from '../consumer/notification-consumer.service.js';
import type { EventLogConsumerService } from '../event-log/event-log-consumer.service.js';
import type { NotificationEventPublisher } from '../outbox/notification-event-publisher.js';
import {
  BrokerHealthService,
  type BrokerHealthStatus,
} from './broker-health.service.js';
import type {
  BrokerHealthStateRepository,
  PersistedBrokerState,
} from './broker-health-state.repository.js';
import { BrokerMetricsService } from './broker-metrics.service.js';

const UNAVAILABLE_EVENT_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const RECOVERED_EVENT_ID = 'aaaaaaaa-0000-4000-8000-000000000002';
const OUTAGE_ID = 'aaaaaaaa-0000-4000-8000-000000000003';

function persisted(
  overrides: Partial<PersistedBrokerState> = {},
): PersistedBrokerState {
  return {
    brokerId: 'rabbitmq',
    serviceId: 'notification-service',
    state: 'AVAILABLE',
    outageId: null,
    unavailableEventId: null,
    recoveredEventId: null,
    detectedAt: null,
    consecutiveFailures: 0,
    lastReason: null,
    lastCheckAt: null,
    ...overrides,
  };
}

/** In-memory stand-in for broker_health_state, with the repository's contract. */
function buildStates(initial: PersistedBrokerState | null = null) {
  let row = initial;
  const states = {
    read: vi.fn(async () => row),
    openOutage: vi.fn(
      async (params: {
        brokerId: string;
        serviceId: string;
        outageId: string;
        unavailableEventId: string;
        recoveredEventId: string;
        detectedAt: Date;
        reason: string;
        consecutiveFailures: number;
      }) => {
        if (row && row.state === 'UNAVAILABLE') {
          // Idempotent per outage: keep the EXISTING identity.
          return { opened: false, state: row };
        }
        row = persisted({
          brokerId: params.brokerId,
          serviceId: params.serviceId,
          state: 'UNAVAILABLE',
          outageId: params.outageId,
          unavailableEventId: params.unavailableEventId,
          recoveredEventId: params.recoveredEventId,
          detectedAt: params.detectedAt,
          consecutiveFailures: params.consecutiveFailures,
          lastReason: params.reason,
          lastCheckAt: params.detectedAt,
        });
        return { opened: true, state: row };
      },
    ),
    closeOutage: vi.fn(async () => {
      if (!row || row.state === 'AVAILABLE') {
        return { closed: false, state: row };
      }
      const previous = row;
      row = persisted({
        brokerId: row.brokerId,
        serviceId: row.serviceId,
        state: 'AVAILABLE',
      });
      return { closed: true, state: previous };
    }),
    recordCheck: vi.fn(async () => undefined),
  };
  return {
    states: states as unknown as BrokerHealthStateRepository,
    spy: states,
    current: () => row,
  };
}

interface Harness {
  service: BrokerHealthService;
  gate: DefaultBrokerAvailabilityGate;
  metrics: BrokerMetricsService;
  published: () => EventEnvelope[];
  publish: ReturnType<typeof vi.fn>;
  transaction: ReturnType<typeof vi.fn>;
  setProbe: (mode: 'ok' | 'down') => void;
  failNextTransaction: () => void;
  notificationConsumer: {
    queue: string;
    resubscribe: ReturnType<typeof vi.fn>;
  };
  eventLogConsumer: { queue: string; resubscribe: ReturnType<typeof vi.fn> };
  spy: ReturnType<typeof buildStates>['spy'];
  current: () => PersistedBrokerState | null;
  order: string[];
}

function build(
  options: {
    persistedState?: PersistedBrokerState | null;
    probe?: 'ok' | 'down';
    env?: Record<string, string>;
  } = {},
): Harness {
  const order: string[] = [];
  const store = buildStates(options.persistedState ?? null);
  let probeMode: 'ok' | 'down' = options.probe ?? 'ok';
  let transactionShouldFail = false;

  const published: EventEnvelope[] = [];
  const publish = vi.fn(async (envelope: EventEnvelope) => {
    published.push(envelope);
    order.push(`publish:${envelope.eventType}`);
    return { enqueued: true };
  });

  const channel = {
    close: vi.fn(async () => undefined),
    checkQueue: vi.fn(async () => ({ messageCount: 2, consumerCount: 0 })),
  };
  const connection = {
    createChannel: vi.fn(async () => {
      if (probeMode === 'down') {
        // A realistic driver error: the code is short, the message is not and
        // must never reach a payload or a log line.
        throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5672'), {
          code: 'ECONNREFUSED',
        });
      }
      return channel;
    }),
    close: vi.fn(async () => undefined),
  };

  const manager = { query: vi.fn() };
  const transaction = vi.fn(async (work: (m: unknown) => Promise<unknown>) => {
    if (transactionShouldFail) throw new Error('db down');
    return work(manager);
  });
  const db = { transaction } as unknown as DataSource;

  const notificationConsumer = {
    queue: 'notification-service.events',
    isEnabled: vi.fn(() => true),
    resubscribe: vi.fn(async () => {
      order.push('resubscribe:events');
      return true;
    }),
  };
  const eventLogConsumer = {
    queue: 'notification-service.event-log',
    resubscribe: vi.fn(async () => {
      order.push('resubscribe:event-log');
      return true;
    }),
  };

  const envMap: Record<string, string> = {
    // The periodic loop stays off: tests drive checkNow() explicitly.
    BROKER_HEALTH_ENABLED: 'false',
    BROKER_HEALTH_CHECK_INTERVAL_MS: '30000',
    BROKER_HEALTH_FAILURE_THRESHOLD: '2',
    BROKER_HEALTH_RECOVERY_THRESHOLD: '2',
    BROKER_HEALTH_PROBE_TIMEOUT_MS: '200',
    BROKER_RECONNECT_BASE_DELAY_MS: '1000',
    BROKER_RECONNECT_MAX_DELAY_MS: '30000',
    ...options.env,
  };
  const config = {
    get: (key: string) => envMap[key],
  } as unknown as ConfigService;

  const metrics = new BrokerMetricsService();
  const gate = new DefaultBrokerAvailabilityGate(true);
  const service = new BrokerHealthService(
    config,
    db,
    store.states,
    { publish } as unknown as NotificationEventPublisher,
    metrics,
    connection as unknown as never,
    notificationConsumer as unknown as NotificationConsumerService,
    eventLogConsumer as unknown as EventLogConsumerService,
    gate,
  );

  return {
    service,
    gate,
    metrics,
    published: () => published,
    publish,
    transaction,
    setProbe: (mode) => {
      probeMode = mode;
    },
    failNextTransaction: () => {
      transactionShouldFail = true;
    },
    notificationConsumer,
    eventLogConsumer,
    spy: store.spy,
    current: store.current,
    order,
  };
}

async function bootstrapped(options: Parameters<typeof build>[0] = {}) {
  const harness = build(options);
  await harness.service.onApplicationBootstrap();
  return harness;
}

async function check(harness: Harness, times: number): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await harness.service.checkNow();
  }
}

describe('BrokerHealthService — outage confirmation', () => {
  it('keeps the broker AVAILABLE and the gate open while probes succeed', async () => {
    const harness = await bootstrapped();
    await check(harness, 3);

    expect(harness.gate.isAvailable()).toBe(true);
    expect(harness.published()).toEqual([]);
    expect(harness.spy.openOutage).not.toHaveBeenCalled();
    expect(harness.spy.recordCheck).toHaveBeenCalledTimes(3);
  });

  it('confirms an outage only after the failure threshold, then pauses the gate and records the event durably', async () => {
    const harness = await bootstrapped({ probe: 'down' });

    await check(harness, 1);
    // One failure is not a confirmed outage yet.
    expect(harness.gate.isAvailable()).toBe(true);
    expect(harness.published()).toEqual([]);

    await check(harness, 1);
    expect(harness.gate.isAvailable()).toBe(false);
    expect(harness.spy.openOutage).toHaveBeenCalledTimes(1);

    const events = harness.published();
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe('MessageBrokerUnavailable');
    expect(events[0].producer).toBe('notification-service');
    const payload = events[0].payload as Record<string, unknown>;
    expect(payload.brokerId).toBe('rabbitmq');
    expect(payload.serviceId).toBe('notification-service');
    expect(payload.consecutiveFailures).toBe(2);
    // Short reason code only: never the raw driver message.
    expect(payload.reason).toBe('ECONNREFUSED');
    expect(payload).not.toHaveProperty('lastError');
    expect(JSON.stringify(payload)).not.toContain('10.0.0.5');
    expect(String(payload.detectedAt).endsWith('Z')).toBe(true);
    // The envelope eventId is the persisted one, so a retry cannot duplicate it.
    expect(events[0].eventId).toBe(harness.current()?.unavailableEventId);
    expect(harness.current()?.state).toBe('UNAVAILABLE');
    expect(harness.metrics.snapshot().recovery.outages).toBe(1);
  });

  it('records the outage and the event in ONE transaction', async () => {
    const harness = await bootstrapped({ probe: 'down' });
    await check(harness, 2);
    expect(harness.transaction).toHaveBeenCalledTimes(1);
    expect(harness.publish).toHaveBeenCalledTimes(1);
  });

  it('does not record a second MessageBrokerUnavailable for the same outage', async () => {
    const harness = await bootstrapped({ probe: 'down' });
    await check(harness, 4);

    expect(harness.spy.openOutage).toHaveBeenCalled();
    const events = harness.published();
    expect(
      events.filter((e) => e.eventType === 'MessageBrokerUnavailable'),
    ).toHaveLength(1);
    expect(harness.current()?.state).toBe('UNAVAILABLE');
  });

  it('retries a durable record that failed, on the next confirmed check', async () => {
    const harness = await bootstrapped({ probe: 'down' });
    harness.failNextTransaction();
    await check(harness, 2);
    // The transition happened but nothing could be written.
    expect(harness.gate.isAvailable()).toBe(false);
    expect(harness.published()).toEqual([]);
    expect(harness.current()).toBeNull();

    // Next failed probe retries the durable record.
    (
      harness.transaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(async (work: (m: unknown) => Promise<unknown>) =>
      work({ query: vi.fn() }),
    );
    await check(harness, 1);
    expect(harness.published().map((e) => e.eventType)).toEqual([
      'MessageBrokerUnavailable',
    ]);
    expect(harness.current()?.state).toBe('UNAVAILABLE');
  });
});

describe('BrokerHealthService — recovery', () => {
  it('re-declares the topology and resubscribes consumers BEFORE recording the recovery', async () => {
    const detectedAt = new Date(Date.now() - 120000);
    const harness = await bootstrapped({
      persistedState: persisted({
        state: 'UNAVAILABLE',
        outageId: OUTAGE_ID,
        unavailableEventId: UNAVAILABLE_EVENT_ID,
        recoveredEventId: RECOVERED_EVENT_ID,
        detectedAt,
      }),
      probe: 'ok',
    });

    // A restart during an outage: the gate starts closed and no second
    // Unavailable event is produced.
    expect(harness.gate.isAvailable()).toBe(false);
    expect(harness.published()).toEqual([]);

    await check(harness, 2);

    expect(harness.order).toEqual([
      'resubscribe:events',
      'resubscribe:event-log',
      'publish:MessageBrokerRecovered',
    ]);
    expect(harness.gate.isAvailable()).toBe(true);
    expect(harness.notificationConsumer.resubscribe).toHaveBeenCalledTimes(1);
    expect(harness.eventLogConsumer.resubscribe).toHaveBeenCalledTimes(1);

    const events = harness.published();
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe('MessageBrokerRecovered');
    expect(events[0].eventId).toBe(RECOVERED_EVENT_ID);
    const payload = events[0].payload as Record<string, unknown>;
    expect(payload.brokerId).toBe('rabbitmq');
    // Outage length measured from the DURABLE detection time, so it spans the
    // restart instead of restarting at zero.
    expect(payload.outageMs).toBeGreaterThanOrEqual(120000);
    expect(payload.reconnectAttempts).toBeGreaterThanOrEqual(0);
    expect(String(payload.recoveredAt).endsWith('Z')).toBe(true);
    expect(harness.current()?.state).toBe('AVAILABLE');
    expect(harness.metrics.snapshot().recovery.recoveries).toBe(1);
    expect(harness.metrics.snapshot().recovery.consumerResubscribes).toBe(2);
    expect(harness.metrics.snapshot().recovery.topologyRedeclares).toBe(2);
  });

  it('keeps the gate closed and retries consumer restore when the first resubscribe fails', async () => {
    const harness = await bootstrapped({
      persistedState: persisted({
        state: 'UNAVAILABLE',
        outageId: OUTAGE_ID,
        unavailableEventId: UNAVAILABLE_EVENT_ID,
        recoveredEventId: RECOVERED_EVENT_ID,
        detectedAt: new Date(Date.now() - 120000),
      }),
      probe: 'ok',
    });
    harness.notificationConsumer.resubscribe
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await check(harness, 2);

    expect(harness.gate.isAvailable()).toBe(false);
    expect(harness.published()).toEqual([]);
    expect(harness.notificationConsumer.resubscribe).toHaveBeenCalledTimes(1);
    expect(harness.eventLogConsumer.resubscribe).toHaveBeenCalledTimes(1);

    // The next successful health check retries restoration. Only after both
    // required consumers are subscribed does the service open the gate and
    // enqueue MessageBrokerRecovered.
    await check(harness, 1);

    expect(harness.gate.isAvailable()).toBe(true);
    expect(harness.notificationConsumer.resubscribe).toHaveBeenCalledTimes(2);
    expect(harness.eventLogConsumer.resubscribe).toHaveBeenCalledTimes(2);
    expect(harness.published().map((event) => event.eventType)).toEqual([
      'MessageBrokerRecovered',
    ]);
  });

  it('needs the recovery threshold of consecutive good probes', async () => {
    const harness = await bootstrapped({
      persistedState: persisted({
        state: 'UNAVAILABLE',
        outageId: OUTAGE_ID,
        unavailableEventId: UNAVAILABLE_EVENT_ID,
        recoveredEventId: RECOVERED_EVENT_ID,
        detectedAt: new Date(Date.now() - 5000),
      }),
      probe: 'ok',
    });

    await check(harness, 1);
    expect(harness.gate.isAvailable()).toBe(false);
    expect(harness.published()).toEqual([]);

    await check(harness, 1);
    expect(harness.gate.isAvailable()).toBe(true);
    expect(harness.published().map((e) => e.eventType)).toEqual([
      'MessageBrokerRecovered',
    ]);
  });

  it('measures DLQ depth after a successful check', async () => {
    const harness = await bootstrapped();
    await check(harness, 1);
    const snapshot = harness.metrics.snapshot();
    expect(snapshot.dlq.queues.map((q) => q.queue)).toEqual([
      'notification-service.events.dlq',
      'notification-service.event-log.dlq',
    ]);
    expect(snapshot.dlq.totalDepth).toBe(4);
  });

  it('reports the operational status', async () => {
    const harness = await bootstrapped({ probe: 'down' });
    await check(harness, 2);
    const status: BrokerHealthStatus = await harness.service.getStatus();

    expect(status.brokerId).toBe('rabbitmq');
    expect(status.serviceId).toBe('notification-service');
    expect(status.state).toBe('UNAVAILABLE');
    expect(status.gateAvailable).toBe(false);
    expect(status.persisted.state).toBe('UNAVAILABLE');
    expect(status.monitoring.failureThreshold).toBe(2);
    expect(status.metrics.broker?.checksFailed).toBe(2);
  });

  it('stops cleanly on shutdown', async () => {
    const harness = await bootstrapped();
    await expect(
      harness.service.onApplicationShutdown(),
    ).resolves.toBeUndefined();
  });
});
