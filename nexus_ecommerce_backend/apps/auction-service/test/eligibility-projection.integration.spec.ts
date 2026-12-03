import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  buildEventEnvelope,
  buildRoutingKey,
  defaultEventRegistry,
} from '@nexus/event-bus';
import {
  RabbitMQConnection,
  RabbitMQConsumer,
  RabbitMQPublisher,
  RETRY_PROFILES,
} from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import amqplib from 'amqplib';
import { createAuctionDataSource } from '../src/database/data-source.js';
import {
  AUCTION_MANUAL_DB_NAME,
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
} from '../src/database/database-url.js';
import { EligibilityProjectionConsumerService } from '../src/eligibility/eligibility-projection-consumer.service.js';
import { AuctionEligibilityService } from '../src/eligibility/eligibility.service.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error(
    'Auction eligibility integration test refuses NODE_ENV=production.',
  );
}
const manualUrl = resolveAuctionDatabaseUrl();
const parsed = new URL(manualUrl);
if (
  !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname) ||
  parsed.pathname.replace(/^\/+/, '') !== AUCTION_MANUAL_DB_NAME
) {
  throw new Error(`Integration tests require local ${AUCTION_MANUAL_DB_NAME}.`);
}
const testUrl = new URL(manualUrl);
testUrl.pathname = `/${AUCTION_TEST_DB_NAME}`;
const adminUrl = new URL(manualUrl);
adminUrl.pathname = '/postgres';
const rabbitUrl = process.env.RABBITMQ_URL;
if (!rabbitUrl)
  throw new Error(
    'Set RABBITMQ_URL for Auction eligibility integration tests.',
  );

const exchange = process.env.RABBITMQ_EXCHANGE ?? 'nexus.events';
const testUser = '10000000-0000-4000-8000-000000000001';

async function waitFor<T>(
  read: () => Promise<T>,
  check: (value: T) => boolean,
): Promise<T> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = await read();
    if (check(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for eligibility projection event.');
}

describe('Auction eligibility projection (PostgreSQL + RabbitMQ)', () => {
  let db: DataSource;
  let broker: amqplib.ChannelModel;
  let channel: amqplib.Channel;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let consumer: RabbitMQConsumer;
  let handler: EligibilityProjectionConsumerService;
  const queue = `auction-eligibility-test.${randomUUID()}`;

  beforeAll(async () => {
    const admin = new DataSource({
      type: 'postgres',
      url: adminUrl.toString(),
    });
    await admin.initialize();
    try {
      const exists = await admin.query(
        'SELECT 1 FROM pg_database WHERE datname=$1',
        [AUCTION_TEST_DB_NAME],
      );
      if (!exists.length)
        await admin.query(`CREATE DATABASE "${AUCTION_TEST_DB_NAME}"`);
    } finally {
      await admin.destroy();
    }
    db = createAuctionDataSource(testUrl.toString());
    await db.initialize();
    await db.runMigrations();
    await db.query(
      'TRUNCATE auction_eligibility_penalties, auction_eligibility_policy, auction_eligibility_projection, processed_messages',
    );

    broker = await amqplib.connect(rabbitUrl!);
    channel = await broker.createChannel();
    await channel.assertExchange(exchange, 'topic', {
      durable: true,
      alternateExchange: 'nexus.events.ae',
    });
    await channel.assertQueue(queue, {
      durable: false,
      exclusive: false,
      autoDelete: true,
    });
    await channel.bindQueue(
      queue,
      exchange,
      buildRoutingKey('user', 'ReputationScoreUpdated'),
    );
    await channel.bindQueue(
      queue,
      exchange,
      buildRoutingKey('system', 'SystemConfigUpdated'),
    );
    await channel.bindQueue(
      queue,
      exchange,
      buildRoutingKey('user', 'UserUpdated'),
    );

    connection = new RabbitMQConnection(rabbitUrl!);
    publisher = new RabbitMQPublisher(connection);
    consumer = new RabbitMQConsumer(connection, publisher);
    handler = new EligibilityProjectionConsumerService(
      db,
      connection,
      consumer,
      { get: () => undefined } as ConfigService,
    );
    await consumer.consume({
      queue,
      retryProfile: RETRY_PROFILES.default,
      prefetch: 10,
      handler: (envelope) => handler.handleEnvelope(envelope),
    });
  }, 20000);

  afterAll(async () => {
    await consumer?.close().catch(() => undefined);
    await connection?.close().catch(() => undefined);
    await channel?.deleteQueue(queue).catch(() => undefined);
    await broker?.close().catch(() => undefined);
    await db?.destroy().catch(() => undefined);
    const admin = new DataSource({
      type: 'postgres',
      url: adminUrl.toString(),
    });
    await admin.initialize();
    try {
      await admin.query(
        `DROP DATABASE IF EXISTS "${AUCTION_TEST_DB_NAME}" WITH (FORCE)`,
      );
    } finally {
      await admin.destroy();
    }
  }, 20000);

  it('applies a real event, ignores a late event, and deduplicates redelivery', async () => {
    const firstId = randomUUID();
    const first = defaultEventRegistry.createEvent({
      eventId: firstId,
      eventType: 'ReputationScoreUpdated',
      eventVersion: 1,
      producer: 'identity-service',
      timestamp: '2026-11-12T00:00:02.000Z',
      payload: { userId: testUser, score: 39, trustLevel: 'STANDARD' },
    });
    await publisher.publish(
      exchange,
      buildRoutingKey('user', 'ReputationScoreUpdated'),
      first,
    );
    await waitFor(
      () =>
        db.query(
          'SELECT reputation_score FROM auction_eligibility_projection WHERE user_id=$1',
          [testUser],
        ),
      (rows) => rows.length === 1 && Number(rows[0].reputation_score) === 39,
    );

    const late = buildEventEnvelope({
      eventId: randomUUID(),
      eventType: 'ReputationScoreUpdated',
      eventVersion: 1,
      producer: 'identity-service',
      timestamp: '2026-11-12T00:00:01.000Z',
      payload: { userId: testUser, score: 90, trustLevel: 'STANDARD' },
    });
    await publisher.publish(
      exchange,
      buildRoutingKey('user', 'ReputationScoreUpdated'),
      late,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const afterLate = await db.query(
      'SELECT reputation_score FROM auction_eligibility_projection WHERE user_id=$1',
      [testUser],
    );
    expect(Number(afterLate[0].reputation_score)).toBe(39);

    await publisher.publish(
      exchange,
      buildRoutingKey('user', 'ReputationScoreUpdated'),
      first,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const processed = await db.query(
      'SELECT count(*)::int AS count FROM processed_messages WHERE message_id=$1 AND consumer_name=$2',
      [firstId, 'auction-service.eligibility'],
    );
    expect(processed[0].count).toBe(1);

    const accountEvent = defaultEventRegistry.createEvent({
      eventType: 'UserUpdated',
      eventVersion: 1,
      producer: 'identity-service',
      timestamp: '2026-11-12T00:00:02.500Z',
      payload: { userId: testUser, status: 'ACTIVE' },
    });
    await publisher.publish(
      exchange,
      buildRoutingKey('user', 'UserUpdated'),
      accountEvent,
    );
    await waitFor(
      () =>
        db.query(
          'SELECT account_status FROM auction_eligibility_projection WHERE user_id=$1',
          [testUser],
        ),
      (rows) => rows.length === 1 && rows[0].account_status === 'ACTIVE',
    );

    const policyEventId = randomUUID();
    const policyEvent = defaultEventRegistry.createEvent({
      eventId: policyEventId,
      eventType: 'SystemConfigUpdated',
      eventVersion: 1,
      producer: 'identity-service',
      timestamp: '2026-11-12T00:00:03.000Z',
      payload: {
        key: 'MIN_REPUTATION_TO_BID',
        configValue: 30,
        updatedBy: '10000000-0000-4000-8000-000000000002',
      },
    });
    await publisher.publish(
      exchange,
      buildRoutingKey('system', 'SystemConfigUpdated'),
      policyEvent,
    );
    const policy = await waitFor(
      () =>
        db.query(
          `SELECT config_value #>> '{}' AS value FROM auction_eligibility_policy
           WHERE config_key='MIN_REPUTATION_TO_BID'`,
        ),
      (rows) => rows.length === 1 && Number(rows[0].value) === 30,
    );
    expect(Number(policy[0].value)).toBe(30);

    const stalePolicyId = randomUUID();
    const stalePolicy = buildEventEnvelope({
      eventId: stalePolicyId,
      eventType: 'SystemConfigUpdated',
      eventVersion: 1,
      producer: 'identity-service',
      timestamp: '2026-11-12T00:00:02.500Z',
      payload: {
        key: 'MIN_REPUTATION_TO_BID',
        configValue: 80,
        updatedBy: '10000000-0000-4000-8000-000000000002',
      },
    });
    await publisher.publish(
      exchange,
      buildRoutingKey('system', 'SystemConfigUpdated'),
      stalePolicy,
    );
    await waitFor(
      () =>
        db.query(
          'SELECT 1 FROM processed_messages WHERE message_id=$1 AND consumer_name=$2',
          [stalePolicyId, 'auction-service.eligibility'],
        ),
      (rows) => rows.length === 1,
    );
    const afterStalePolicy = await db.query(
      `SELECT config_value #>> '{}' AS value FROM auction_eligibility_policy
       WHERE config_key='MIN_REPUTATION_TO_BID'`,
    );
    expect(Number(afterStalePolicy[0].value)).toBe(30);
    const eligibility = new AuctionEligibilityService(db, {
      get: () => undefined,
    } as ConfigService);
    await expect(
      eligibility.assertEligible(testUser, 'AUCTION.BID'),
    ).resolves.toBeUndefined();
  }, 15000);
});
