import { describe, expect, it, vi } from 'vitest';
import type { Channel } from 'amqplib';
import { RabbitMQPublisher } from '../src/publisher.service.js';
import { declareTopology } from '../src/topology-setup.js';
import { RabbitMQModule } from '../src/rabbitmq.module.js';
import type { RabbitMQConnection } from '../src/rabbitmq.connection.js';
import {
  EXCHANGE_ALTERNATE,
  EXCHANGE_EVENTS,
  QUEUE_UNROUTED,
} from '../src/constants.js';
import type { ConsumerTopology } from '../src/topology.js';

describe('RabbitMQPublisher (unit)', () => {
  it('should publish persistent JSON and await confirms', async () => {
    const published: Array<{
      exchange: string;
      routingKey: string;
      options: { persistent: boolean; contentType: string };
    }> = [];
    const confirmChannel = {
      publish: vi.fn(
        (
          exchange: string,
          routingKey: string,
          _content: Buffer,
          options: { persistent: boolean; contentType: string },
        ) => {
          published.push({ exchange, routingKey, options });
        },
      ),
      waitForConfirms: vi.fn().mockResolvedValue(undefined),
    };
    const connection = {
      createConfirmChannel: vi.fn().mockResolvedValue(confirmChannel),
    } as unknown as RabbitMQConnection;

    const publisher = new RabbitMQPublisher(connection);
    await publisher.publish('nexus.events', 'a.B', { x: 1 });

    expect(published).toHaveLength(1);
    expect(published[0].exchange).toBe('nexus.events');
    expect(published[0].options.persistent).toBe(true);
    expect(published[0].options.contentType).toBe('application/json');
    expect(confirmChannel.waitForConfirms).toHaveBeenCalledTimes(1);
  });
});

describe('declareTopology (unit)', () => {
  it('should declare exchanges, queues and bindings for each consumer', async () => {
    const calls: string[] = [];
    const channel = {
      assertExchange: vi.fn((name: string) => {
        calls.push(`exchange:${name}`);
      }),
      assertQueue: vi.fn((name: string) => {
        calls.push(`queue:${name}`);
      }),
      bindQueue: vi.fn((queue: string, exchange: string, key: string) => {
        calls.push(`bind:${exchange}->${queue}:${key}`);
      }),
    } as unknown as Channel;

    const consumer: ConsumerTopology = {
      service: 'test-service',
      queue: 'test-service.events',
      routingKeys: ['test.A', 'test.B'],
      retryProfile: { name: 'default', delaysMs: [1000, 5000] },
    };

    await declareTopology(channel, [consumer]);

    expect(calls).toContain(`exchange:${EXCHANGE_EVENTS}`);
    expect(calls).toContain(`exchange:${EXCHANGE_ALTERNATE}`);
    expect(calls).toContain(`queue:${QUEUE_UNROUTED}`);
    expect(calls).toContain('queue:test-service.events');
    expect(calls).toContain('queue:test-service.events.retry.1s');
    expect(calls).toContain('queue:test-service.events.retry.5s');
    expect(calls).toContain('queue:test-service.events.dlq');
    expect(
      calls.filter((c) =>
        c.startsWith('bind:nexus.events->test-service.events:'),
      ),
    ).toHaveLength(2);
  });
});

describe('RabbitMQModule (unit)', () => {
  it('should provide connection, publisher and consumer', () => {
    const mod = RabbitMQModule.forRoot();
    expect(mod.providers?.length).toBe(3);
    expect(mod.exports?.length).toBe(3);
  });
});
