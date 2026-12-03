import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import amqplib from 'amqplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { RabbitMQConnection, RabbitMQPublisher } from '@nexus/rabbitmq';
import {
  AUCTION_MANUAL_DB_NAME,
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
} from '../src/database/database-url.js';
import { createAuctionDataSource } from '../src/database/data-source.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error(
    'Auction outbox integration tests refuse NODE_ENV=production.',
  );
}

const manualUrl = resolveAuctionDatabaseUrl();
const parsedManualUrl = new URL(manualUrl);
if (
  !['localhost', '127.0.0.1', '::1'].includes(parsedManualUrl.hostname) ||
  parsedManualUrl.pathname.replace(/^\/+/, '') !== AUCTION_MANUAL_DB_NAME
) {
  throw new Error(
    `Outbox integration tests require local ${AUCTION_MANUAL_DB_NAME}.`,
  );
}
const testUrl = new URL(manualUrl);
testUrl.pathname = `/${AUCTION_TEST_DB_NAME}`;
const maintenanceUrl = new URL(manualUrl);
maintenanceUrl.pathname = '/postgres';
const rabbitUrl = process.env.RABBITMQ_URL;
if (!rabbitUrl)
  throw new Error('Set RABBITMQ_URL for RabbitMQ integration tests.');

const EXCHANGE = 'nexus.events';
const payload = (bidId: string) => ({
  auctionId: '10000000-0000-4000-8000-000000000001',
  bidId,
  bidderId: '10000000-0000-4000-8000-000000000002',
  amount: '500000',
  placedAt: '2026-11-12T00:00:00.000Z',
  currency: 'VND',
});

const config = {
  get: (key: string) => (key === 'RABBITMQ_EXCHANGE' ? EXCHANGE : undefined),
} as ConfigService;

async function ensureTestDatabase(): Promise<void> {
  const admin = new DataSource({
    type: 'postgres',
    url: maintenanceUrl.toString(),
  });
  await admin.initialize();
  try {
    const result = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname=$1',
      [AUCTION_TEST_DB_NAME],
    );
    if (result.length === 0)
      await admin.query(`CREATE DATABASE "${AUCTION_TEST_DB_NAME}"`);
  } finally {
    await admin.destroy();
  }
}

describe('Auction outbox relay (PostgreSQL + RabbitMQ integration)', () => {
  let db: DataSource;
  let broker: amqplib.ChannelModel;
  let channel: amqplib.Channel;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let queue: string;
  const received: Array<Record<string, unknown>> = [];

  beforeAll(async () => {
    await ensureTestDatabase();
    db = createAuctionDataSource(testUrl.toString());
    await db.initialize();
    await db.runMigrations();
    await db.query('TRUNCATE outbox');

    broker = await amqplib.connect(rabbitUrl);
    channel = await broker.createChannel();
    await channel.assertExchange(EXCHANGE, 'topic', {
      durable: true,
      alternateExchange: 'nexus.events.ae',
    });
    queue = `auction-neb63-it-${randomUUID()}`;
    await channel.assertQueue(queue, { exclusive: true, autoDelete: true });
    await channel.bindQueue(queue, EXCHANGE, 'auction.BidPlaced');
    await channel.consume(queue, (message) => {
      if (!message) return;
      received.push(
        JSON.parse(message.content.toString('utf8')) as Record<string, unknown>,
      );
      channel.ack(message);
    });

    connection = new RabbitMQConnection(rabbitUrl);
    publisher = new RabbitMQPublisher(connection);
  }, 30000);

  afterAll(async () => {
    await channel?.deleteQueue(queue).catch(() => undefined);
    await channel?.close().catch(() => undefined);
    await broker?.close().catch(() => undefined);
    await connection?.close().catch(() => undefined);
    if (db?.isInitialized) {
      await db.query('TRUNCATE outbox').catch(() => undefined);
      await db.undoLastMigration().catch(() => undefined);
      await db.destroy();
    }
  }, 30000);

  async function enqueue(bidId: string): Promise<string> {
    const [row] = await db.query(
      `INSERT INTO outbox(aggregate_id,event_type,event_version,payload)
       VALUES($1,'BidPlaced',1,$2::jsonb) RETURNING id`,
      ['10000000-0000-4000-8000-000000000001', JSON.stringify(payload(bidId))],
    );
    return row.id as string;
  }

  async function waitForReceived(count: number): Promise<void> {
    const end = Date.now() + 5000;
    while (received.length < count && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  it('publishes to RabbitMQ and marks the PostgreSQL row PUBLISHED', async () => {
    const id = await enqueue('b1000000-0000-4000-8000-000000000001');
    const relay = new OutboxRelayService(db, publisher, config);
    const result = await relay.relayBatch();
    await waitForReceived(1);
    const [row] = await db.query('SELECT status FROM outbox WHERE id=$1', [id]);
    expect(result.succeeded).toBe(1);
    expect(row.status).toBe('PUBLISHED');
    expect(received[0].eventId).toBe(id);
  }, 15000);

  it('persists a failed attempt then retries and publishes through RabbitMQ', async () => {
    const id = await enqueue('b1000000-0000-4000-8000-000000000002');
    const failOnce = {
      publish: async () => {
        throw new Error('temporary broker failure');
      },
    } as unknown as RabbitMQPublisher;
    const failed = await new OutboxRelayService(
      db,
      failOnce,
      config,
    ).relayBatch();
    const [afterFailure] = await db.query(
      'SELECT status,retry_count FROM outbox WHERE id=$1',
      [id],
    );
    expect(failed.failed).toBe(1);
    expect(afterFailure.status).toBe('FAILED');
    expect(afterFailure.retry_count).toBe(1);

    const retried = await new OutboxRelayService(
      db,
      publisher,
      config,
    ).relayBatch();
    await waitForReceived(2);
    const [afterRetry] = await db.query(
      'SELECT status FROM outbox WHERE id=$1',
      [id],
    );
    expect(retried.succeeded).toBe(1);
    expect(afterRetry.status).toBe('PUBLISHED');
    expect(received.filter((event) => event.eventId === id)).toHaveLength(1);
  }, 15000);

  it('does not publish duplicates when two relay instances race on the same rows', async () => {
    const ids = await Promise.all([
      enqueue('b1000000-0000-4000-8000-000000000003'),
      enqueue('b1000000-0000-4000-8000-000000000004'),
    ]);
    const relays = [
      new OutboxRelayService(db, publisher, config),
      new OutboxRelayService(db, publisher, config),
    ];
    await Promise.all(relays.map((relay) => relay.relayBatch()));
    await waitForReceived(4);
    for (const id of ids) {
      expect(received.filter((event) => event.eventId === id)).toHaveLength(1);
    }
  }, 15000);
});
