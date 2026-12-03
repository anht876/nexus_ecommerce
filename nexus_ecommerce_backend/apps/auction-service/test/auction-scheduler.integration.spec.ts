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
import { AuctionSchedulerMetricsService } from '../src/scheduler/auction-scheduler-metrics.service.js';
import { AuctionSchedulerService } from '../src/scheduler/auction-scheduler.service.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error(
    'Auction scheduler integration tests refuse NODE_ENV=production.',
  );
}

const manualUrl = resolveAuctionDatabaseUrl();
const parsedManualUrl = new URL(manualUrl);
if (
  !['localhost', '127.0.0.1', '::1'].includes(parsedManualUrl.hostname) ||
  parsedManualUrl.pathname.replace(/^\/+/, '') !== AUCTION_MANUAL_DB_NAME
) {
  throw new Error(
    `Scheduler integration tests require local ${AUCTION_MANUAL_DB_NAME}.`,
  );
}
const testUrl = new URL(manualUrl);
testUrl.pathname = `/${AUCTION_TEST_DB_NAME}`;
const maintenanceUrl = new URL(manualUrl);
maintenanceUrl.pathname = '/postgres';
const rabbitUrl = process.env.RABBITMQ_URL;
if (!rabbitUrl) {
  throw new Error('Set RABBITMQ_URL for Auction scheduler integration tests.');
}

const exchange = process.env.RABBITMQ_EXCHANGE ?? 'nexus.events';
const config = {
  get: (key: string) => (key === 'RABBITMQ_EXCHANGE' ? exchange : undefined),
} as ConfigService;
const queue = `auction-scheduler-it-${randomUUID()}`;
const auctionIds: string[] = [];
const received: Array<Record<string, unknown>> = [];

async function ensureTestDatabase(): Promise<void> {
  const admin = new DataSource({
    type: 'postgres',
    url: maintenanceUrl.toString(),
  });
  await admin.initialize();
  try {
    const exists = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname=$1',
      [AUCTION_TEST_DB_NAME],
    );
    if (!exists.length) {
      await admin.query(`CREATE DATABASE "${AUCTION_TEST_DB_NAME}"`);
    }
  } finally {
    await admin.destroy();
  }
}

describe('Auction durable scheduler (PostgreSQL + RabbitMQ integration)', () => {
  let db: DataSource;
  let secondDb: DataSource;
  let broker: amqplib.ChannelModel;
  let channel: amqplib.Channel;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;

  beforeAll(async () => {
    await ensureTestDatabase();
    db = createAuctionDataSource(testUrl.toString());
    await db.initialize();
    await db.runMigrations();
    secondDb = createAuctionDataSource(testUrl.toString());
    await secondDb.initialize();

    broker = await amqplib.connect(rabbitUrl!);
    channel = await broker.createChannel();
    await channel.assertExchange(exchange, 'topic', {
      durable: true,
      alternateExchange: 'nexus.events.ae',
    });
    await channel.assertQueue(queue, {
      durable: false,
      exclusive: true,
      autoDelete: true,
    });
    await channel.bindQueue(queue, exchange, 'auction.AuctionStarted');
    await channel.bindQueue(queue, exchange, 'auction.AuctionEnded');
    await channel.consume(queue, (message) => {
      if (!message) return;
      received.push(
        JSON.parse(message.content.toString('utf8')) as Record<string, unknown>,
      );
      channel.ack(message);
    });
    connection = new RabbitMQConnection(rabbitUrl!);
    publisher = new RabbitMQPublisher(connection);
  }, 30000);

  afterAll(async () => {
    if (db?.isInitialized && auctionIds.length) {
      await db.query('DELETE FROM outbox WHERE aggregate_id=ANY($1::text[])', [
        auctionIds,
      ]);
      await db.query(
        'DELETE FROM auction_settlements WHERE auction_id=ANY($1::uuid[])',
        [auctionIds],
      );
      await db.query('DELETE FROM auctions WHERE id=ANY($1::uuid[])', [
        auctionIds,
      ]);
    }
    if (secondDb?.isInitialized) await secondDb.destroy();
    if (db?.isInitialized) await db.destroy();
    await channel?.deleteQueue(queue).catch(() => undefined);
    await channel?.close().catch(() => undefined);
    await broker?.close().catch(() => undefined);
    await connection?.close().catch(() => undefined);
  }, 30000);

  async function createAuction(
    status: 'SCHEDULED' | 'ACTIVE',
    startAt: Date,
    endAt: Date,
    withBid = false,
  ) {
    const id = randomUUID();
    auctionIds.push(id);
    const productId = randomUUID();
    const sellerId = randomUUID();
    const winnerId = withBid ? randomUUID() : null;
    await db.query(
      `INSERT INTO auctions
         (id, product_id, seller_id, starting_price, bid_increment,
          start_at, end_at, status, visibility, current_highest_bid, highest_bidder_id)
       VALUES($1,$2,$3,100.00,10.00,$4,$5,$6,'PUBLIC',$7,$8)`,
      [
        id,
        productId,
        sellerId,
        startAt,
        endAt,
        status,
        withBid ? '115.00' : null,
        winnerId,
      ],
    );
    if (withBid && winnerId) {
      await db.query(
        `INSERT INTO bids (auction_id,bidder_id,amount,placed_at,idempotency_key)
         VALUES ($1,$2,115.00,$3,$4)`,
        [id, winnerId, new Date(endAt.getTime() - 60_000), `it-${id}`],
      );
    }
    return { id, productId, sellerId, winnerId };
  }

  function scheduler(source: DataSource = db) {
    return new AuctionSchedulerService(
      source,
      config,
      new AuctionSchedulerMetricsService(),
    );
  }

  async function publishPending(expectedEvents: number) {
    const result = await new OutboxRelayService(
      db,
      publisher,
      config,
    ).relayBatch();
    expect(result.failed).toBe(0);
    const deadline = Date.now() + 5000;
    while (received.length < expectedEvents && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(received).toHaveLength(expectedEvents);
  }

  it('starts an auction at the due time, records lag, and publishes AuctionStarted', async () => {
    const now = new Date();
    const auction = await createAuction(
      'SCHEDULED',
      new Date(now.getTime() - 2000),
      new Date(now.getTime() + 60 * 60 * 1000),
    );
    const metrics = new AuctionSchedulerMetricsService();
    const result = await new AuctionSchedulerService(
      db,
      config,
      metrics,
    ).processDueAuctions(now);
    expect(result).toEqual({ started: 1, ended: 0 });
    const [row] = await db.query(
      'SELECT status, version FROM auctions WHERE id=$1',
      [auction.id],
    );
    expect(row).toMatchObject({ status: 'ACTIVE', version: 2 });
    expect(metrics.getSnapshot().start).toBeGreaterThanOrEqual(2);
    expect(metrics.renderPrometheusMetrics()).toContain(
      'auction_scheduler_lag_seconds{transition="start"}',
    );

    await publishPending(1);
    expect(received[0]).toMatchObject({
      eventType: 'AuctionStarted',
      payload: {
        auctionId: auction.id,
        productId: auction.productId,
        sellerId: auction.sellerId,
      },
    });
  }, 15000);

  it('catches up overdue persisted work after a scheduler restart', async () => {
    const scheduledAt = new Date(Date.now() - 15 * 60 * 1000);
    const auction = await createAuction(
      'SCHEDULED',
      scheduledAt,
      new Date(Date.now() + 60 * 60 * 1000),
    );
    const stoppedInstance = scheduler();
    expect(stoppedInstance).toBeDefined();
    const restartedInstance = scheduler();
    await expect(restartedInstance.processDueAuctions()).resolves.toMatchObject(
      {
        started: 1,
      },
    );
    const [row] = await db.query('SELECT status FROM auctions WHERE id=$1', [
      auction.id,
    ]);
    expect(row.status).toBe('ACTIVE');
    await publishPending(2);
    expect(received[1]).toMatchObject({
      eventType: 'AuctionStarted',
      payload: { auctionId: auction.id },
    });
  }, 15000);

  it('ends an expired auction with its winner snapshot and publishes AuctionEnded', async () => {
    const auction = await createAuction(
      'ACTIVE',
      new Date(Date.now() - 60 * 60 * 1000),
      new Date(Date.now() - 10 * 60 * 1000),
      true,
    );
    const processedAt = new Date();
    await expect(scheduler().processDueAuctions(processedAt)).resolves.toEqual({
      started: 0,
      ended: 1,
    });
    const [row] = await db.query(
      'SELECT status, version FROM auctions WHERE id=$1',
      [auction.id],
    );
    expect(row).toMatchObject({ status: 'SETTLED', version: 2 });
    await publishPending(3);
    expect(received[2]).toMatchObject({
      eventType: 'AuctionEnded',
      payload: {
        auctionId: auction.id,
        winnerId: auction.winnerId,
        finalPrice: '115.00',
        currency: 'VND',
      },
    });
  }, 15000);

  it('lets two scheduler instances claim a due transition only once', async () => {
    const auction = await createAuction(
      'SCHEDULED',
      new Date(Date.now() - 60 * 1000),
      new Date(Date.now() + 60 * 60 * 1000),
    );
    const now = new Date();
    const results = await Promise.all([
      scheduler(db).processDueAuctions(now),
      scheduler(secondDb).processDueAuctions(now),
    ]);
    expect(results[0].started + results[1].started).toBe(1);
    const events = await db.query(
      `SELECT id FROM outbox WHERE aggregate_id=$1 AND event_type='AuctionStarted'`,
      [auction.id],
    );
    expect(events).toHaveLength(1);
    await publishPending(4);
    expect(received[3]).toMatchObject({
      eventType: 'AuctionStarted',
      payload: { auctionId: auction.id },
    });
  }, 15000);

  it('reads the latest end_at after an anti-sniping extension', async () => {
    const now = new Date();
    const auction = await createAuction(
      'ACTIVE',
      new Date(now.getTime() - 60 * 60 * 1000),
      new Date(now.getTime() - 60 * 1000),
    );
    await db.query('UPDATE auctions SET end_at=$2 WHERE id=$1', [
      auction.id,
      new Date(now.getTime() + 60 * 60 * 1000),
    ]);
    await expect(
      scheduler().processDueAuctions(new Date(now.getTime() + 5 * 60 * 1000)),
    ).resolves.toMatchObject({ ended: 0 });

    await db.query('UPDATE auctions SET end_at=$2 WHERE id=$1', [
      auction.id,
      new Date(now.getTime() + 4 * 60 * 1000),
    ]);
    await expect(
      scheduler().processDueAuctions(new Date(now.getTime() + 5 * 60 * 1000)),
    ).resolves.toMatchObject({ ended: 1 });
    await publishPending(5);
    expect(received[4]).toMatchObject({
      eventType: 'AuctionEnded',
      payload: { auctionId: auction.id },
    });
  }, 15000);

  it('rolls back the lifecycle state if its outbox event cannot be inserted', async () => {
    const auction = await createAuction(
      'SCHEDULED',
      new Date(Date.now() - 60 * 1000),
      new Date(Date.now() + 60 * 60 * 1000),
    );
    const suffix = randomUUID().replaceAll('-', '');
    const functionName = `reject_auction_start_${suffix}`;
    const triggerName = `reject_auction_start_trigger_${suffix}`;
    await db.query(`
      CREATE FUNCTION ${functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.event_type='AuctionStarted' THEN
          RAISE EXCEPTION 'integration test scheduler outbox failure' USING ERRCODE='P0001';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.query(`
      CREATE TRIGGER ${triggerName} BEFORE INSERT ON outbox
      FOR EACH ROW EXECUTE FUNCTION ${functionName}();
    `);
    try {
      await expect(scheduler().processDueAuctions()).rejects.toThrow(
        'integration test scheduler outbox failure',
      );
      const [row] = await db.query(
        'SELECT status, version FROM auctions WHERE id=$1',
        [auction.id],
      );
      const events = await db.query(
        `SELECT id FROM outbox WHERE aggregate_id=$1 AND event_type='AuctionStarted'`,
        [auction.id],
      );
      expect(row).toMatchObject({ status: 'SCHEDULED', version: 1 });
      expect(events).toHaveLength(0);
    } finally {
      await db.query(`DROP TRIGGER IF EXISTS ${triggerName} ON outbox`);
      await db.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    }
  }, 15000);
});
