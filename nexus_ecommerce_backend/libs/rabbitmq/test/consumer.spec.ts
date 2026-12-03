import { describe, expect, it, vi } from 'vitest';
import type { ConsumeMessage } from 'amqplib';
import { RabbitMQConsumer } from '../src/consumer.service.js';
import type { RabbitMQConnection } from '../src/rabbitmq.connection.js';
import type { RabbitMQPublisher } from '../src/publisher.service.js';
import { DLQ_ROUTING_KEY } from '../src/constants.js';

const delay = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeMessage(
  retryCount?: number,
  eventType = 'OrderPaid',
): ConsumeMessage {
  return {
    content: Buffer.from(
      JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType,
        eventVersion: 1,
        producer: 'commerce-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-1',
        payload: {
          orderId: 'ORD-1',
          buyerId: '50000000-0000-4000-8000-000000000001',
          amount: '1000',
          currency: 'VND',
          paymentMethod: 'STRIPE',
          transactionRef: 'tx-1',
          paidAt: '2026-10-18T08:00:00.000Z',
        },
      }),
    ),
    fields: {
      deliveryTag: 1,
      consumerTag: 'ctag',
      exchange: '',
      routingKey: '',
      redelivered: false,
    },
    properties: {
      headers:
        retryCount === undefined ? undefined : { 'x-retry-count': retryCount },
    },
  } as unknown as ConsumeMessage;
}

interface PublishCall {
  exchange: string;
  routingKey: string;
  headers?: Record<string, unknown>;
}

function setup(handlerResult: () => Promise<string> | string) {
  const acked: unknown[] = [];
  let consumeHandler: ((msg: ConsumeMessage | null) => void) | undefined;
  const publishes: PublishCall[] = [];

  const channel = {
    prefetch: vi.fn(),
    consume: vi.fn(
      (_queue: string, handler: (msg: ConsumeMessage | null) => void) => {
        consumeHandler = handler;
      },
    ),
    ack: vi.fn((msg: ConsumeMessage) => {
      acked.push(msg);
    }),
  };

  const connection = {
    createChannel: vi.fn().mockResolvedValue(channel),
  } as unknown as RabbitMQConnection;

  const publisher = {
    publish: vi.fn(
      async (
        exchange: string,
        routingKey: string,
        _content: Buffer,
        options?: { headers?: Record<string, unknown> },
      ) => {
        publishes.push({ exchange, routingKey, headers: options?.headers });
      },
    ),
  } as unknown as RabbitMQPublisher;

  const consumer = new RabbitMQConsumer(connection, publisher);
  const options = {
    queue: 'notification-service.events',
    retryProfile: { name: 'default' as const, delaysMs: [1000, 5000] },
    prefetch: 1,
    handler: handlerResult,
  };

  return {
    consumer,
    options,
    channel,
    acked,
    publishes,
    getHandler: () => consumeHandler!,
  };
}

describe('RabbitMQConsumer (unit)', () => {
  it('should ack without republishing when the handler acks', async () => {
    const { consumer, options, acked, publishes, getHandler } = setup(
      () => 'ack',
    );
    await consumer.consume(options);
    getHandler()(makeMessage());
    await delay();

    expect(acked.length).toBe(1);
    expect(publishes.length).toBe(0);
  });

  it('should republish to the retry exchange with an incremented retry count', async () => {
    const { consumer, options, acked, publishes, getHandler } = setup(
      () => 'retry',
    );
    await consumer.consume(options);
    getHandler()(makeMessage());
    await delay();

    expect(acked.length).toBe(1);
    expect(publishes.length).toBe(1);
    expect(publishes[0].exchange).toBe('notification-service.events.retry');
    expect(publishes[0].routingKey).toBe('1s');
    expect(publishes[0].headers?.['x-retry-count']).toBe(1);
  });

  it('should dead-letter when retries are exhausted', async () => {
    const { consumer, options, acked, publishes, getHandler } = setup(
      () => 'retry',
    );
    await consumer.consume(options);
    getHandler()(makeMessage(2)); // delaysMs length is 2, retry count already 2
    await delay();

    expect(acked.length).toBe(1);
    expect(publishes.length).toBe(1);
    expect(publishes[0].exchange).toBe('notification-service.events.dlx');
    expect(publishes[0].routingKey).toBe(DLQ_ROUTING_KEY);
  });

  it('should dead-letter unparseable messages straight to the DLQ', async () => {
    const { consumer, options, acked, publishes, getHandler } = setup(
      () => 'ack',
    );
    await consumer.consume(options);
    getHandler()(makeMessage(undefined, 'UnknownEvent'));
    await delay();

    expect(acked.length).toBe(1);
    expect(publishes.length).toBe(1);
    expect(publishes[0].exchange).toBe('notification-service.events.dlx');
    expect(publishes[0].routingKey).toBe(DLQ_ROUTING_KEY);
  });
});
