import { describe, expect, it, vi } from 'vitest';
import type {
  Channel,
  ChannelModel,
  ConfirmChannel,
  ConsumeMessage,
} from 'amqplib';
import {
  DEFAULT_RETRY_PROFILE,
  EXCHANGE_EVENTS,
  RabbitMQConnection,
  RabbitMQConsumer,
  RabbitMQPublisher,
  dlqQueue,
  retryQueue,
  type ConsumeOptions,
  type ConsumerTopology,
} from '../src/index.js';

// ------------------------------------------------------------------- fakes

interface FakeChannel {
  prefetch: ReturnType<typeof vi.fn>;
  consume: ReturnType<typeof vi.fn>;
  ack: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  assertExchange: ReturnType<typeof vi.fn>;
  assertQueue: ReturnType<typeof vi.fn>;
  bindQueue: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
}

function makeChannel(): FakeChannel {
  return {
    prefetch: vi.fn(async () => undefined),
    consume: vi.fn(async () => ({ consumerTag: 'ctag' })),
    ack: vi.fn(),
    close: vi.fn(async () => undefined),
    assertExchange: vi.fn(async () => ({})),
    assertQueue: vi.fn(async () => ({ messageCount: 0, consumerCount: 0 })),
    bindQueue: vi.fn(async () => ({})),
    on: vi.fn(),
  };
}

interface FakeConfirmChannel {
  publish: ReturnType<typeof vi.fn>;
  waitForConfirms: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
}

function makeConfirmChannel(): FakeConfirmChannel {
  return {
    publish: vi.fn(() => true),
    waitForConfirms: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    on: vi.fn(),
  };
}

/** A connection model whose 'close' the test can fire like the broker would. */
function makeConnectionModel() {
  const handlers = new Map<string, Array<() => void>>();
  const channels: FakeChannel[] = [];
  const confirmChannels: FakeConfirmChannel[] = [];
  const raw = {
    on: vi.fn((event: string, handler: () => void) => {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    }),
    createChannel: vi.fn(async () => {
      const channel = makeChannel();
      channels.push(channel);
      return channel as unknown as Channel;
    }),
    createConfirmChannel: vi.fn(async () => {
      const channel = makeConfirmChannel();
      confirmChannels.push(channel);
      return channel as unknown as ConfirmChannel;
    }),
    close: vi.fn(async () => undefined),
  };
  return {
    model: raw as unknown as ChannelModel,
    raw,
    channels,
    confirmChannels,
    /** Simulates a server-initiated close (socket drop), not an app close(). */
    emitClose: () => {
      for (const handler of [...(handlers.get('close') ?? [])]) handler();
    },
  };
}

function makeConnection() {
  const fake = makeConnectionModel();
  const connectFn = vi.fn(async () => fake.model);
  const connection = new RabbitMQConnection('amqp://test', { connectFn });
  return { connection, fake, connectFn };
}

const TOPOLOGY: ConsumerTopology = {
  service: 'notification-service',
  queue: 'notification-service.events',
  routingKeys: ['auction.AuctionWon', 'system.MessageBrokerRecovered'],
  retryProfile: { name: 'default', delaysMs: [1000, 5000] },
};

function consumeOptions(queue = TOPOLOGY.queue): ConsumeOptions {
  return {
    queue,
    retryProfile: DEFAULT_RETRY_PROFILE,
    prefetch: 3,
    handler: () => 'ack',
  };
}

function orderPaidMessage(): ConsumeMessage {
  return {
    content: Buffer.from(
      JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType: 'OrderPaid',
        eventVersion: 1,
        producer: 'commerce-service',
        timestamp: '2026-11-07T08:00:00.000Z',
        traceId: 'trace-restore',
        payload: {
          orderId: 'ORD-1',
          buyerId: '50000000-0000-4000-8000-000000000001',
          amount: '1000',
          currency: 'VND',
          paymentMethod: 'STRIPE',
          transactionRef: 'tx-1',
          paidAt: '2026-11-07T08:00:00.000Z',
        },
      }),
    ),
    fields: {
      deliveryTag: 1,
      consumerTag: 'ctag',
      exchange: '',
      routingKey: '',
      redelivered: true,
    },
    properties: { headers: undefined },
  } as unknown as ConsumeMessage;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// ------------------------------------------------------- resubscribe (NEB-77)

describe('RabbitMQConsumer.resubscribe (unit)', () => {
  it('returns false when nothing was ever subscribed', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );

    expect(consumer.hasSubscription()).toBe(false);
    expect(consumer.subscribedQueue).toBeUndefined();
    await expect(consumer.resubscribe()).resolves.toBe(false);
    await expect(consumer.resubscribe({ topology: [TOPOLOGY] })).resolves.toBe(
      false,
    );
    // Nothing was opened just to discover there is nothing to restore.
    expect(fake.raw.createChannel).not.toHaveBeenCalled();
  });

  it('restores the stored subscription on a fresh channel', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );
    await consumer.consume(consumeOptions());
    expect(consumer.hasSubscription()).toBe(true);
    expect(consumer.subscribedQueue).toBe(TOPOLOGY.queue);
    const firstChannel = fake.channels[0];

    await expect(consumer.resubscribe()).resolves.toBe(true);

    expect(fake.channels).toHaveLength(2);
    const second = fake.channels[1];
    expect(second).not.toBe(firstChannel);
    expect(second.prefetch).toHaveBeenCalledWith(3);
    expect(second.consume).toHaveBeenCalledWith(
      TOPOLOGY.queue,
      expect.any(Function),
      { noAck: false },
    );
    // The previous channel was released, not leaked.
    expect(firstChannel.close).toHaveBeenCalledTimes(1);
  });

  it('re-declares the topology first when one is supplied', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );
    await consumer.consume(consumeOptions());
    fake.channels.length = 0;

    await consumer.resubscribe({ topology: [TOPOLOGY] });

    // Channel 1 declares the topology and is closed again; channel 2 consumes.
    expect(fake.channels).toHaveLength(2);
    const [declareChannel, consumeChannel] = fake.channels;

    const declaredQueues = declareChannel.assertQueue.mock.calls.map(
      (call) => call[0],
    );
    expect(declaredQueues).toContain(TOPOLOGY.queue);
    expect(declaredQueues).toContain(dlqQueue(TOPOLOGY.queue));
    expect(declaredQueues).toContain(retryQueue(TOPOLOGY.queue, 1000));
    expect(declaredQueues).toContain(retryQueue(TOPOLOGY.queue, 5000));

    const declaredExchanges = declareChannel.assertExchange.mock.calls.map(
      (call) => call[0],
    );
    expect(declaredExchanges).toContain(EXCHANGE_EVENTS);
    expect(declaredExchanges).toContain(`${TOPOLOGY.queue}.retry`);
    expect(declaredExchanges).toContain(`${TOPOLOGY.queue}.dlx`);

    const bindings = declareChannel.bindQueue.mock.calls.map(
      (call) => `${call[0]}<-${call[2]}`,
    );
    expect(bindings).toContain(`${TOPOLOGY.queue}<-auction.AuctionWon`);
    expect(bindings).toContain(
      `${TOPOLOGY.queue}<-system.MessageBrokerRecovered`,
    );

    expect(declareChannel.close).toHaveBeenCalledTimes(1);
    expect(consumeChannel.consume).toHaveBeenCalledWith(
      TOPOLOGY.queue,
      expect.any(Function),
      { noAck: false },
    );
  });

  it('closes the declaration channel even when declaring fails', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );
    await consumer.consume(consumeOptions());
    fake.channels.length = 0;
    // PRECONDITION_FAILED: a queue already exists with different arguments.
    fake.raw.createChannel.mockImplementationOnce(async () => {
      const channel = makeChannel();
      channel.assertQueue.mockRejectedValue(
        Object.assign(new Error('PRECONDITION_FAILED'), { code: 406 }),
      );
      fake.channels.push(channel);
      return channel as unknown as Channel;
    });

    await expect(
      consumer.resubscribe({ topology: [TOPOLOGY] }),
    ).rejects.toThrow('PRECONDITION_FAILED');
    expect(fake.channels[0].close).toHaveBeenCalledTimes(1);
    // The subscription is kept so a later attempt can still restore it.
    expect(consumer.hasSubscription()).toBe(true);
  });

  it('consume() twice closes the previous channel (no leaked consumer)', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );

    await consumer.consume(consumeOptions('queue-a'));
    await consumer.consume(consumeOptions('queue-b'));

    expect(fake.channels).toHaveLength(2);
    expect(fake.channels[0].close).toHaveBeenCalledTimes(1);
    expect(fake.channels[1].consume).toHaveBeenCalledWith(
      'queue-b',
      expect.any(Function),
      { noAck: false },
    );
    expect(consumer.subscribedQueue).toBe('queue-b');
  });

  it('close() drops the subscription so resubscribe will not resurrect it', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );
    await consumer.consume(consumeOptions());

    await consumer.close();

    expect(consumer.hasSubscription()).toBe(false);
    expect(fake.channels[0].close).toHaveBeenCalledTimes(1);
    await expect(consumer.resubscribe()).resolves.toBe(false);
  });

  it('drops the cached channel on disconnect so the restore uses a live one', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );
    await consumer.consume(consumeOptions());
    const dead = fake.channels[0];

    fake.emitClose();
    await consumer.resubscribe();

    expect(fake.channels).toHaveLength(2);
    expect(fake.channels[1]).not.toBe(dead);
    expect(fake.channels[1].consume).toHaveBeenCalled();
  });

  it('acks a redelivered message on the restored channel, not the dead one', async () => {
    const { connection, fake } = makeConnection();
    const consumer = new RabbitMQConsumer(
      connection,
      new RabbitMQPublisher(connection),
    );
    const handler = vi.fn(() => 'ack' as const);
    await consumer.consume({ ...consumeOptions(), handler });

    fake.emitClose();
    await consumer.resubscribe();

    const dead = fake.channels[0];
    const live = fake.channels[1];
    dead.ack.mockClear();
    const deliver = live.consume.mock.calls[0][1] as (
      msg: ConsumeMessage | null,
    ) => void;

    deliver(orderPaidMessage());
    await tick();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(live.ack).toHaveBeenCalledTimes(1);
    expect(dead.ack).not.toHaveBeenCalled();
  });
});

// ------------------------------------- cached channels dropped on disconnect

describe('disconnect handling (unit)', () => {
  it('publisher recreates its confirm channel after a disconnect', async () => {
    const { connection, fake } = makeConnection();
    const publisher = new RabbitMQPublisher(connection);

    await publisher.publish('nexus.events', 'a.B', { x: 1 });
    await publisher.publish('nexus.events', 'a.B', { x: 2 });
    expect(fake.confirmChannels).toHaveLength(1);

    fake.emitClose();
    await publisher.publish('nexus.events', 'a.B', { x: 3 });

    expect(fake.confirmChannels).toHaveLength(2);
    expect(fake.confirmChannels[1].publish).toHaveBeenCalledTimes(1);
    // All three messages were still published: none was dropped by the switch.
    expect(
      fake.confirmChannels.reduce(
        (total, channel) => total + channel.publish.mock.calls.length,
        0,
      ),
    ).toBe(3);
  });

  it('connection reports the state and collapses concurrent connects', async () => {
    const { connection, connectFn } = makeConnection();
    expect(connection.getState()).toBe('disconnected');

    await connection.createChannel();
    expect(connection.getState()).toBe('connected');
    expect(connectFn).toHaveBeenCalledTimes(1);

    await Promise.all([connection.connect(), connection.connect()]);
    expect(connectFn).toHaveBeenCalledTimes(1);
  });

  it('notifies onDisconnect once and reconnects on the next channel request', async () => {
    const { connection, fake, connectFn } = makeConnection();
    const listener = vi.fn();
    const off = connection.onDisconnect(listener);
    await connection.createChannel();

    fake.emitClose();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(connection.getState()).toBe('disconnected');

    await connection.createChannel();
    expect(connectFn).toHaveBeenCalledTimes(2);
    expect(connection.getState()).toBe('connected');

    off();
    fake.emitClose();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('an intentional close() does not look like an outage', async () => {
    const { connection, fake } = makeConnection();
    const listener = vi.fn();
    connection.onDisconnect(listener);
    await connection.createChannel();

    await connection.close();
    fake.emitClose();

    expect(listener).not.toHaveBeenCalled();
    expect(connection.isClosed()).toBe(true);
    expect(connection.getState()).toBe('disconnected');
    expect(fake.raw.close).toHaveBeenCalledTimes(1);
    expect(fake.channels[0].close).toHaveBeenCalledTimes(1);
  });

  it('a throwing disconnect listener does not break the others', async () => {
    const { connection, fake } = makeConnection();
    const second = vi.fn();
    connection.onDisconnect(() => {
      throw new Error('listener blew up');
    });
    connection.onDisconnect(second);
    await connection.createChannel();

    expect(() => fake.emitClose()).not.toThrow();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('a failed connect leaves the state disconnected and stays retryable', async () => {
    let attempt = 0;
    const { model } = makeConnectionModel();
    const connection = new RabbitMQConnection('amqp://test', {
      connectFn: async () => {
        attempt += 1;
        if (attempt === 1) {
          throw Object.assign(new Error('connect ECONNREFUSED'), {
            code: 'ECONNREFUSED',
          });
        }
        return model;
      },
    });

    await expect(connection.createChannel()).rejects.toThrow('ECONNREFUSED');
    expect(connection.getState()).toBe('disconnected');

    await expect(connection.createChannel()).resolves.toBeDefined();
    expect(connection.getState()).toBe('connected');
  });
});
