import { describe, expect, it, vi } from 'vitest';
import type { Channel } from 'amqplib';
import {
  getQueueDepth,
  getQueueDepths,
  type QueueDepth,
  type RabbitMQConnection,
} from '../src/index.js';

interface FakeChannel {
  checkQueue: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function fakeConnection(
  behaviour: (
    queue: string,
  ) => Promise<{ messageCount: number; consumerCount: number }>,
): {
  connection: Pick<RabbitMQConnection, 'createChannel'>;
  channels: FakeChannel[];
} {
  const channels: FakeChannel[] = [];
  const connection = {
    createChannel: vi.fn(async () => {
      const channel: FakeChannel = {
        checkQueue: vi.fn(async (queue: string) => behaviour(queue)),
        close: vi.fn(async () => undefined),
      };
      channels.push(channel);
      return channel as unknown as Channel;
    }),
  };
  return { connection, channels };
}

describe('getQueueDepth (unit)', () => {
  it('returns message and consumer counts for an existing queue', async () => {
    const { connection, channels } = fakeConnection(async () => ({
      messageCount: 7,
      consumerCount: 2,
    }));

    const depth = await getQueueDepth(
      connection,
      'notification-service.events.dlq',
    );

    expect(depth).toEqual<QueueDepth>({
      queue: 'notification-service.events.dlq',
      messageCount: 7,
      consumerCount: 2,
      exists: true,
    });
    expect(channels[0].checkQueue).toHaveBeenCalledWith(
      'notification-service.events.dlq',
    );
  });

  it('reports a missing queue without throwing', async () => {
    const { connection } = fakeConnection(async () => {
      // AMQP 404: checkQueue rejects and the broker closes the channel.
      throw Object.assign(new Error('NOT_FOUND - no queue "gone.dlq"'), {
        code: 404,
      });
    });

    const depth = await getQueueDepth(connection, 'gone.dlq');

    expect(depth).toEqual<QueueDepth>({
      queue: 'gone.dlq',
      messageCount: null,
      consumerCount: null,
      exists: false,
    });
  });

  it('always closes its own short-lived channel, on success and on failure', async () => {
    const ok = fakeConnection(async () => ({
      messageCount: 1,
      consumerCount: 0,
    }));
    await getQueueDepth(ok.connection, 'q1');
    expect(ok.channels).toHaveLength(1);
    expect(ok.channels[0].close).toHaveBeenCalledTimes(1);

    const broken = fakeConnection(async () => {
      throw new Error('channel closed');
    });
    await getQueueDepth(broken.connection, 'q2');
    expect(broken.channels[0].close).toHaveBeenCalledTimes(1);
  });

  it('survives a channel that cannot even be created', async () => {
    const connection = {
      createChannel: vi.fn(async () => {
        throw new Error('connect ECONNREFUSED');
      }),
    } as unknown as Pick<RabbitMQConnection, 'createChannel'>;

    const depth = await getQueueDepth(connection, 'q');
    expect(depth).toEqual<QueueDepth>({
      queue: 'q',
      messageCount: null,
      consumerCount: null,
      exists: false,
    });
  });

  it('swallows a close() rejection', async () => {
    const channels: FakeChannel[] = [];
    const connection = {
      createChannel: vi.fn(async () => {
        const channel: FakeChannel = {
          checkQueue: vi.fn(async () => ({
            messageCount: 3,
            consumerCount: 0,
          })),
          close: vi.fn(async () => {
            throw new Error('already closing');
          }),
        };
        channels.push(channel);
        return channel as unknown as Channel;
      }),
    };

    await expect(getQueueDepth(connection, 'q')).resolves.toMatchObject({
      messageCount: 3,
      exists: true,
    });
  });

  it('never leaks the broker error message to the caller', async () => {
    const { connection } = fakeConnection(async () => {
      throw new Error('access refused for user nexus on vhost /secret');
    });

    const depth = await getQueueDepth(connection, 'q');
    expect(JSON.stringify(depth)).not.toContain('/secret');
    expect(depth.exists).toBe(false);
  });
});

describe('getQueueDepths (unit)', () => {
  it('measures every queue, keeping the requested order', async () => {
    const { connection } = fakeConnection(async (queue) => ({
      messageCount: queue.endsWith('.dlq') ? 4 : 0,
      consumerCount: 1,
    }));

    const depths = await getQueueDepths(connection, [
      'notification-service.events.dlq',
      'notification-service.event-log.dlq',
    ]);

    expect(depths.map((depth) => depth.queue)).toEqual([
      'notification-service.events.dlq',
      'notification-service.event-log.dlq',
    ]);
    expect(depths.every((depth) => depth.messageCount === 4)).toBe(true);
  });

  it('mixes measurable and missing queues without aborting', async () => {
    const { connection } = fakeConnection(async (queue) => {
      if (queue === 'missing.dlq') throw new Error('NOT_FOUND');
      return { messageCount: 2, consumerCount: 0 };
    });

    const depths = await getQueueDepths(connection, [
      'present.dlq',
      'missing.dlq',
      'also-present.dlq',
    ]);

    expect(depths.map((depth) => depth.exists)).toEqual([true, false, true]);
    expect(depths[1].messageCount).toBeNull();
    expect(depths[0].messageCount).toBe(2);
  });

  it('returns an empty list for no queues', async () => {
    const { connection } = fakeConnection(async () => ({
      messageCount: 0,
      consumerCount: 0,
    }));
    await expect(getQueueDepths(connection, [])).resolves.toEqual([]);
  });
});
