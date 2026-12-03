import amqplib from 'amqplib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  EXCHANGE_EVENTS,
  RETRY_COUNT_HEADER,
  RabbitMQConnection,
  RabbitMQConsumer,
  RabbitMQPublisher,
  declareTopology,
  dlqQueue,
  dlxExchange,
  retryExchange,
  retryQueue,
  type ConsumerTopology,
  type MessageOutcome,
} from '../src/index.js';

const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';

async function ping(): Promise<boolean> {
  try {
    const conn = await amqplib.connect(url);
    await conn.close();
    return true;
  } catch {
    return false;
  }
}

const available = await ping();

// Unique per run so stale queues from previous runs never interfere.
const RUN_ID = String(Date.now());

function orderPaidMessage(eventId: string): Buffer {
  return Buffer.from(
    JSON.stringify({
      eventId,
      eventType: 'OrderPaid',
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
  );
}

// Consumers declared by the tests; their per-run resources are removed in
// afterAll. Shared resources (nexus.events, nexus.events.ae, system.unrouted)
// are never touched: cleanup only deletes names containing RUN_ID.
const declaredForCleanup: ConsumerTopology[] = [];

function testConsumer(name: string, delaysMs: number[]): ConsumerTopology {
  const consumer: ConsumerTopology = {
    service: name,
    queue: `${name}.events`,
    routingKeys: ['test.Echo'],
    retryProfile: { name: 'default', delaysMs },
  };
  declaredForCleanup.push(consumer);
  return consumer;
}

describe.skipIf(!available)('RabbitMQ topology (integration)', () => {
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let channel: amqplib.Channel;

  beforeAll(async () => {
    connection = new RabbitMQConnection(url);
    publisher = new RabbitMQPublisher(connection);
    channel = await connection.createChannel();
  });

  afterAll(async () => {
    for (const consumer of declaredForCleanup) {
      const queue = consumer.queue;
      if (!queue.includes(RUN_ID)) continue;
      const queues = [
        queue,
        dlqQueue(queue),
        ...consumer.retryProfile.delaysMs.map((ms) => retryQueue(queue, ms)),
      ];
      const exchanges = [retryExchange(queue), dlxExchange(queue)];
      for (const name of queues) {
        await channel.deleteQueue(name).catch(() => undefined);
      }
      for (const name of exchanges) {
        await channel.deleteExchange(name).catch(() => undefined);
      }
    }
    await connection.close();
  });

  it('should declare topology idempotently', async () => {
    const consumers = [testConsumer(`it-topo-${RUN_ID}`, [100])];
    await declareTopology(channel, consumers);
    await declareTopology(channel, consumers);
    // Reaching here without throwing proves idempotency.
  });

  it('should retry then ack when the handler succeeds after a transient failure', async () => {
    const name = `it-retry-${RUN_ID}`;
    await declareTopology(channel, [testConsumer(name, [100, 200])]);

    let attempts = 0;

    const consumer = new RabbitMQConsumer(connection, publisher);
    await consumer.consume({
      queue: `${name}.events`,
      retryProfile: { name: 'default', delaysMs: [100, 200] },
      prefetch: 1,
      handler: async () => {
        attempts += 1;
        return attempts >= 2 ? 'ack' : 'retry';
      },
    });

    await publisher.publish(
      EXCHANGE_EVENTS,
      'test.Echo',
      orderPaidMessage('40000000-0000-4000-8000-000000000001'),
    );

    await vi.waitFor(() => expect(attempts).toBe(2), { timeout: 5000 });
    await consumer.close();
  });

  it('should dead-letter a message after retries are exhausted', async () => {
    const name = `it-dlq-${RUN_ID}`;
    await declareTopology(channel, [testConsumer(name, [100, 100])]);

    const consumer = new RabbitMQConsumer(connection, publisher);
    await consumer.consume({
      queue: `${name}.events`,
      retryProfile: { name: 'default', delaysMs: [100, 100] },
      prefetch: 1,
      handler: async () => 'retry',
    });

    await publisher.publish(
      EXCHANGE_EVENTS,
      'test.Echo',
      orderPaidMessage('40000000-0000-4000-8000-000000000002'),
    );

    await vi.waitFor(
      async () => {
        const dead = await channel.get(dlqQueue(`${name}.events`), {
          noAck: true,
        });
        expect(dead).toBeTruthy();
        expect(dead!.properties.headers?.[RETRY_COUNT_HEADER]).toBe(2);
      },
      { timeout: 5000 },
    );
    await consumer.close();
  });

  it('should not lose an unacked message when the consumer connection dies', async () => {
    const name = `it-redeliver-${RUN_ID}`;
    await declareTopology(channel, [testConsumer(name, [100])]);
    const queue = `${name}.events`;
    const eventId = '40000000-0000-4000-8000-000000000004';

    // Consumer A receives the message and never acks; its whole connection
    // is then closed to simulate a crash.
    const connectionA = new RabbitMQConnection(url);
    const consumerA = new RabbitMQConsumer(
      connectionA,
      new RabbitMQPublisher(connectionA),
    );
    let receivedByA: string | undefined;
    await consumerA.consume({
      queue,
      retryProfile: { name: 'default', delaysMs: [100] },
      prefetch: 1,
      handler: (envelope) => {
        receivedByA = envelope.eventId;
        // Never settles: the message stays unacked until the connection dies.
        return new Promise<MessageOutcome>(() => undefined);
      },
    });

    await publisher.publish(
      EXCHANGE_EVENTS,
      'test.Echo',
      orderPaidMessage(eventId),
    );
    await vi.waitFor(() => expect(receivedByA).toBe(eventId), {
      timeout: 5000,
    });

    await connectionA.close();

    // Consumer B on a fresh connection must receive the same message again:
    // it was requeued by the broker, not lost.
    const connectionB = new RabbitMQConnection(url);
    const consumerB = new RabbitMQConsumer(
      connectionB,
      new RabbitMQPublisher(connectionB),
    );
    let receivedByB: { eventId?: string; redelivered?: boolean } = {};
    await consumerB.consume({
      queue,
      retryProfile: { name: 'default', delaysMs: [100] },
      prefetch: 1,
      handler: async (envelope, msg) => {
        receivedByB = {
          eventId: envelope.eventId,
          redelivered: msg.fields.redelivered,
        };
        return 'ack';
      },
    });

    await vi.waitFor(() => expect(receivedByB.eventId).toBe(eventId), {
      timeout: 5000,
    });
    expect(receivedByB.redelivered).toBe(true);

    await consumerB.close();
    await connectionB.close();
  });

  it('should resubscribe on a fresh connection after an outage and receive the unacked message again', async () => {
    const name = `it-resubscribe-${RUN_ID}`;
    const topology = [testConsumer(name, [100])];
    await declareTopology(channel, topology);
    const queue = `${name}.events`;
    const eventId = '40000000-0000-4000-8000-000000000005';

    const recoveryConnection = new RabbitMQConnection(url);
    const recoveryPublisher = new RabbitMQPublisher(recoveryConnection);
    const consumer = new RabbitMQConsumer(
      recoveryConnection,
      recoveryPublisher,
    );
    let deliveries = 0;
    let redelivered = false;
    await consumer.consume({
      queue,
      retryProfile: { name: 'default', delaysMs: [100] },
      prefetch: 1,
      handler: async (_envelope, message) => {
        deliveries += 1;
        redelivered = message.fields.redelivered;
        if (deliveries === 1) {
          // Simulate work interrupted by a broker connection outage. Closing
          // the connection makes RabbitMQ requeue the unacked delivery.
          return new Promise<MessageOutcome>(() => undefined);
        }
        return 'ack';
      },
    });

    await publisher.publish(
      EXCHANGE_EVENTS,
      'test.Echo',
      orderPaidMessage(eventId),
    );
    await vi.waitFor(() => expect(deliveries).toBe(1), { timeout: 5000 });

    await recoveryConnection.close();
    expect(await consumer.resubscribe({ topology })).toBe(true);
    await vi.waitFor(() => expect(deliveries).toBe(2), { timeout: 5000 });
    expect(redelivered).toBe(true);

    await consumer.close();
    await recoveryConnection.close();
  });

  it('should route unroutable messages to the alternate-exchange queue', async () => {
    // Use a dedicated exchange so the production catch-all binding (`#`) does
    // not interfere with the "unroutable" assertion.
    const unique = `test.ae.${RUN_ID}`;
    const mainExchange = unique;
    const altExchange = `${unique}.ae`;
    const altQueue = `${unique}.unrouted`;

    await channel.assertExchange(mainExchange, 'topic', {
      durable: false,
      alternateExchange: altExchange,
    });
    await channel.assertExchange(altExchange, 'fanout', { durable: false });
    await channel.assertQueue(altQueue, { durable: false });
    await channel.bindQueue(altQueue, altExchange, '');

    try {
      await publisher.publish(
        mainExchange,
        'no.binding.here',
        orderPaidMessage('40000000-0000-4000-8000-000000000003'),
      );

      await vi.waitFor(
        async () => {
          const unrouted = await channel.get(altQueue, { noAck: true });
          expect(unrouted).toBeTruthy();
          expect(unrouted!.fields.routingKey).toBe('no.binding.here');
        },
        { timeout: 5000 },
      );
    } finally {
      await channel.deleteQueue(altQueue).catch(() => undefined);
      await channel.deleteExchange(mainExchange).catch(() => undefined);
      await channel.deleteExchange(altExchange).catch(() => undefined);
    }
  });
});
