/**
 * NEB-77 DLQ CLI integration: exercises the actual replay command against a
 * local RabbitMQ broker. The source DLQ and destination queue are unique per
 * run and removed during cleanup.
 */
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import amqplib from 'amqplib';
import { config as loadDotenv } from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXCHANGE_EVENTS, declareTopology } from '@nexus/rabbitmq';

loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

const RUN_ID = randomUUID().replaceAll('-', '');
const SOURCE_QUEUE = `neb77-dlq-${RUN_ID}.events`;
const DLQ_QUEUE = `${SOURCE_QUEUE}.dlq`;
const TARGET_QUEUE = `neb77-replay-${RUN_ID}.events`;
const EVENT_ID = randomUUID();
const RABBIT_URL =
  process.env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672';
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

describe('NEB-77 DLQ replay (integration)', () => {
  let connection: Awaited<ReturnType<typeof amqplib.connect>> | undefined;
  let channel:
    | Awaited<ReturnType<NonNullable<typeof connection>['createChannel']>>
    | undefined;

  beforeAll(async () => {
    try {
      connection = await amqplib.connect(RABBIT_URL);
      channel = await connection.createChannel();
      // The test should also run against a fresh local broker, so establish the
      // shared exchange/alternate-exchange contract before binding the target.
      await declareTopology(channel, []);
      await channel.assertQueue(DLQ_QUEUE, {
        durable: false,
        autoDelete: true,
      });
      await channel.assertQueue(TARGET_QUEUE, {
        durable: false,
        autoDelete: true,
      });
      await channel.bindQueue(
        TARGET_QUEUE,
        EXCHANGE_EVENTS,
        'commerce.OrderPaid',
      );
    } catch {
      throw new Error(
        'NEB-77 DLQ integration cannot run: local RabbitMQ is unreachable. Start it with docker compose up -d.',
      );
    }
  }, 15000);

  afterAll(async () => {
    if (channel) {
      await channel.deleteQueue(DLQ_QUEUE).catch(() => undefined);
      await channel.deleteQueue(TARGET_QUEUE).catch(() => undefined);
      await channel.close().catch(() => undefined);
    }
    await connection?.close().catch(() => undefined);
  }, 15000);

  it('replays a DLQ message after confirmation, preserving eventId and resetting retry metadata', async () => {
    const envelope = {
      eventId: EVENT_ID,
      eventType: 'OrderPaid',
      eventVersion: 1,
      producer: 'commerce-service',
      timestamp: new Date().toISOString(),
      traceId: EVENT_ID,
      payload: { orderId: randomUUID() },
    };
    const originalBytes = Buffer.from(JSON.stringify(envelope));
    channel!.sendToQueue(DLQ_QUEUE, originalBytes, {
      persistent: true,
      contentType: 'application/json',
      headers: {
        'x-retry-count': 3,
        'x-dead-letter-reason': 'MAX_RETRIES_EXCEEDED',
      },
    });
    await expect
      .poll(async () => (await channel!.checkQueue(DLQ_QUEUE)).messageCount)
      .toBe(1);

    const cliPath = `${REPO_ROOT.replaceAll('\\', '/')}/tools/notification-dlq.cjs`;
    const result = spawnSync(
      process.execPath,
      [
        cliPath,
        'replay',
        '--queue',
        SOURCE_QUEUE,
        '--event-id',
        EVENT_ID,
        '--yes',
        '--broker-url',
        RABBIT_URL,
        '--json',
      ],
      { cwd: REPO_ROOT, encoding: 'utf8', timeout: 15000 },
    );

    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as {
      eventId: string;
      eventType: string;
      routingKey: string;
      replayed: number;
    };
    expect(report).toMatchObject({
      eventId: EVENT_ID,
      eventType: 'OrderPaid',
      routingKey: 'commerce.OrderPaid',
      replayed: 1,
    });

    const replayed = await channel!.get(TARGET_QUEUE, { noAck: true });
    expect(replayed).toBeTruthy();
    expect(replayed!.content).toEqual(originalBytes);
    expect(replayed!.properties.headers).toMatchObject({
      'x-replay-count': 1,
      'x-replayed-from': DLQ_QUEUE,
      'x-replayed-by': 'notification-dlq-cli',
      'x-original-dead-letter-reason': 'MAX_RETRIES_EXCEEDED',
    });
    expect(replayed!.properties.headers).not.toHaveProperty('x-retry-count');
    expect(replayed!.properties.headers).not.toHaveProperty(
      'x-dead-letter-reason',
    );
    expect((await channel!.checkQueue(DLQ_QUEUE)).messageCount).toBe(0);
  }, 20000);
});
