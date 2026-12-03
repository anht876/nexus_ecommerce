import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import type { RabbitMQConnection, RabbitMQConsumer } from '@nexus/rabbitmq';
import { DEFAULT_RETRY_PROFILE, declareTopology } from '@nexus/rabbitmq';
import { NotificationPermanentError } from '../consumer/error-classifier.js';
import { EventLogConsumerService } from './event-log-consumer.service.js';
import { NOTIFICATION_EVENT_LOG_QUEUE } from './event-log.constants.js';
import type { EventLogService } from './event-log.service.js';

// declareTopology would talk to a real amqplib channel; the service only needs
// it to be invoked with the resolved queue before consuming.
vi.mock('@nexus/rabbitmq', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, declareTopology: vi.fn(async () => undefined) };
});

function envelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
    eventType: 'OrderPaid',
    eventVersion: 1,
    producer: 'commerce-service',
    timestamp: '2026-11-01T08:00:00.000Z',
    traceId: 'trace-1',
    payload: { orderId: 'ORD-1' },
    ...overrides,
  } as EventEnvelope;
}

function build(
  env: Record<string, string>,
  recordReceive: ReturnType<typeof vi.fn>,
  consume: ReturnType<typeof vi.fn> = vi.fn(async () => undefined),
) {
  const config = {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
  const consumerClose = vi.fn(async () => undefined);
  const connectionClose = vi.fn(async () => undefined);
  const channelClose = vi.fn(async () => undefined);
  const createChannel = vi.fn(async () => ({ close: channelClose }));
  const consumer = {
    consume,
    close: consumerClose,
  } as unknown as RabbitMQConsumer;
  const connection = {
    close: connectionClose,
    createChannel,
  } as unknown as RabbitMQConnection;
  const eventLogs = { recordReceive } as unknown as EventLogService;
  const service = new EventLogConsumerService(
    config,
    consumer,
    connection,
    eventLogs,
  );
  return {
    service,
    consume,
    consumerClose,
    connectionClose,
    createChannel,
    channelClose,
  };
}

describe('EventLogConsumerService.queue', () => {
  it('defaults to the topology catch-all queue', () => {
    const { service } = build({}, vi.fn());
    expect(service.queue).toBe(NOTIFICATION_EVENT_LOG_QUEUE);
    expect(service.queue).toBe('notification-service.event-log');
  });

  it('honors the EVENT_LOG_QUEUE override (per-run test queues)', () => {
    const { service } = build({ EVENT_LOG_QUEUE: 'custom.event-log' }, vi.fn());
    expect(service.queue).toBe('custom.event-log');
  });
});

describe('EventLogConsumerService.dispatch', () => {
  it('acks after a successful log write', async () => {
    const recordReceive = vi.fn(async () => ({ created: true }));
    const { service } = build({}, recordReceive);
    await expect(service.dispatch(envelope())).resolves.toBe('ack');
    expect(recordReceive).toHaveBeenCalledTimes(1);
  });

  it('acks duplicates (row already logged) without error', async () => {
    const recordReceive = vi.fn(async () => ({ created: false }));
    const { service } = build({}, recordReceive);
    await expect(service.dispatch(envelope())).resolves.toBe('ack');
  });

  it('retries on transient DB failure: the message is never acked-and-dropped', async () => {
    const recordReceive = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    const { service } = build({}, recordReceive);
    await expect(service.dispatch(envelope())).resolves.toBe('retry');
  });

  it('dead-letters permanent data errors', async () => {
    const recordReceive = vi.fn(async () => {
      throw { driverError: { code: '22001' } };
    });
    const { service } = build({}, recordReceive);
    await expect(service.dispatch(envelope())).resolves.toBe('deadletter');
  });

  it('dead-letters application-level permanent errors', async () => {
    const recordReceive = vi.fn(async () => {
      throw new NotificationPermanentError('unloggable');
    });
    const { service } = build({}, recordReceive);
    await expect(service.dispatch(envelope())).resolves.toBe('deadletter');
  });
});

describe('EventLogConsumerService lifecycle', () => {
  beforeEach(() => {
    vi.mocked(declareTopology).mockClear();
  });

  it('always consumes on bootstrap, regardless of NOTIFICATION_CONSUMER_ENABLED', async () => {
    const { service, consume } = build(
      { NOTIFICATION_CONSUMER_ENABLED: 'false' },
      vi.fn(),
    );
    await service.onApplicationBootstrap();
    expect(consume).toHaveBeenCalledTimes(1);
    const options = consume.mock.calls[0][0] as {
      queue: string;
      retryProfile: typeof DEFAULT_RETRY_PROFILE;
      prefetch: number;
      handler: unknown;
    };
    expect(options.queue).toBe(NOTIFICATION_EVENT_LOG_QUEUE);
    expect(options.retryProfile).toBe(DEFAULT_RETRY_PROFILE);
    expect(typeof options.prefetch).toBe('number');
    expect(typeof options.handler).toBe('function');
  });

  it('declares the queue topology (catch-all + retry/DLQ) before consuming, including for an EVENT_LOG_QUEUE override', async () => {
    const { service, channelClose, consume } = build(
      { EVENT_LOG_QUEUE: 'custom.event-log' },
      vi.fn(),
    );
    await service.onApplicationBootstrap();

    expect(declareTopology).toHaveBeenCalledTimes(1);
    const [, bindings] = vi.mocked(declareTopology).mock
      .calls[0] as unknown as [
      unknown,
      Array<{ queue: string; routingKeys: string[] }>,
    ];
    expect(bindings).toHaveLength(1);
    expect(bindings[0].queue).toBe('custom.event-log');
    expect(bindings[0].routingKeys).toEqual(['#']);
    // Topology is declared before the consumer starts, on a channel that is
    // released afterwards.
    expect(vi.mocked(declareTopology).mock.invocationCallOrder[0]).toBeLessThan(
      consume.mock.invocationCallOrder[0],
    );
    expect(channelClose).toHaveBeenCalledTimes(1);
  });

  it('survives a broker outage at bootstrap (HTTP side keeps running)', async () => {
    const consumeFailing = vi.fn(async () => {
      throw new Error('ECONNREFUSED amqp://localhost');
    });
    const { service, consumerClose, connectionClose } = build(
      {},
      vi.fn(),
      consumeFailing,
    );
    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    // Shutdown still closes the module-owned connection, but not a consumer
    // channel that never started.
    await service.onApplicationShutdown();
    expect(consumerClose).not.toHaveBeenCalled();
    expect(connectionClose).toHaveBeenCalledTimes(1);
  });

  it('survives a topology-declaration failure at bootstrap', async () => {
    vi.mocked(declareTopology).mockRejectedValueOnce(
      new Error('ECONNREFUSED amqp://localhost'),
    );
    const { service, consume } = build({}, vi.fn());
    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(consume).not.toHaveBeenCalled();
  });

  it('closes consumer and connection on shutdown after a successful start', async () => {
    const { service, consumerClose, connectionClose } = build({}, vi.fn());
    await service.onApplicationBootstrap();
    await service.onApplicationShutdown();
    expect(consumerClose).toHaveBeenCalledTimes(1);
    expect(connectionClose).toHaveBeenCalledTimes(1);
  });
});
