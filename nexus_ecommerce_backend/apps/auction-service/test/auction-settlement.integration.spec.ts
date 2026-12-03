import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import amqplib from 'amqplib';
import { ConfigService } from '@nestjs/config';
import { buildRoutingKey, type EventEnvelope } from '@nexus/event-bus';
import { RabbitMQConnection, RabbitMQPublisher } from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuctionDataSource } from '../src/database/data-source.js';
import {
  AUCTION_MANUAL_DB_NAME,
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
} from '../src/database/database-url.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { AuctionSchedulerMetricsService } from '../src/scheduler/auction-scheduler-metrics.service.js';
import { AuctionSchedulerService } from '../src/scheduler/auction-scheduler.service.js';
import { AuctionSettlementConsumerService } from '../src/settlement/auction-settlement-consumer.service.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error('NEB-69 integration test refuses NODE_ENV=production.');
}
const manualUrl = new URL(resolveAuctionDatabaseUrl());
if (
  !['localhost', '127.0.0.1', '::1'].includes(manualUrl.hostname) ||
  manualUrl.pathname.replace(/^\/+/, '') !== AUCTION_MANUAL_DB_NAME
) {
  throw new Error(
    `NEB-69 integration test requires local ${AUCTION_MANUAL_DB_NAME}.`,
  );
}
const testUrl = new URL(manualUrl);
testUrl.pathname = `/${AUCTION_TEST_DB_NAME}`;
const adminUrl = new URL(manualUrl);
adminUrl.pathname = '/postgres';
const rabbitUrl = process.env.RABBITMQ_URL;
if (!rabbitUrl)
  throw new Error('Set RABBITMQ_URL for NEB-69 integration tests.');
const exchange = process.env.RABBITMQ_EXCHANGE ?? 'nexus.events';

describe('NEB-69 auction settlement (PostgreSQL + RabbitMQ)', () => {
  let db: DataSource;
  let broker: amqplib.ChannelModel;
  let channel: amqplib.Channel;
  let rabbitConnection: RabbitMQConnection;
  let relay: OutboxRelayService;
  const queue = `auction-settlement-test.${randomUUID()}`;
  const auctionIds = [randomUUID(), randomUUID(), randomUUID()];
  const orderId = randomUUID();
  const endedAt = new Date(Date.now() - 1000);
  const paymentDeadline = new Date(endedAt.getTime() + 24 * 60 * 60_000);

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
      if (!exists.length) {
        await admin.query(`CREATE DATABASE "${AUCTION_TEST_DB_NAME}"`);
      }
    } finally {
      await admin.destroy();
    }

    db = createAuctionDataSource(testUrl.toString());
    await db.initialize();
    await db.runMigrations();
    await db.query('DELETE FROM outbox WHERE aggregate_id = ANY($1::text[])', [
      auctionIds,
    ]);
    await db.query(
      'DELETE FROM auction_settlements WHERE auction_id = ANY($1::uuid[])',
      [auctionIds],
    );
    await db.query('DELETE FROM auctions WHERE id = ANY($1::uuid[])', [
      auctionIds,
    ]);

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
    for (const eventType of [
      'AuctionEnded',
      'AuctionWon',
      'AuctionFailed',
      'AuctionSettled',
      'AuctionPaymentTimeout',
    ]) {
      await channel.bindQueue(
        queue,
        exchange,
        buildRoutingKey('auction', eventType),
      );
    }
    rabbitConnection = new RabbitMQConnection(rabbitUrl!);
    relay = new OutboxRelayService(
      db,
      new RabbitMQPublisher(rabbitConnection),
      {
        get: (key: string) =>
          key === 'RABBITMQ_EXCHANGE' ? exchange : undefined,
      } as ConfigService,
    );
  }, 30_000);

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(
        'DELETE FROM outbox WHERE aggregate_id = ANY($1::text[])',
        [auctionIds],
      );
      await db.query(
        'DELETE FROM auction_settlements WHERE auction_id = ANY($1::uuid[])',
        [auctionIds],
      );
      await db.query('DELETE FROM auctions WHERE id = ANY($1::uuid[])', [
        auctionIds,
      ]);
      await db.destroy();
    }
    await channel?.deleteQueue(queue).catch(() => undefined);
    await channel?.close().catch(() => undefined);
    await broker?.close().catch(() => undefined);
    await rabbitConnection?.close().catch(() => undefined);
  }, 30_000);

  it('settles a tied winner once, emits ordered events, tracks payment, and times out at 24h', async () => {
    const productIds = [randomUUID(), randomUUID(), randomUUID()];
    const sellerId = randomUUID();
    const earlierBidder = randomUUID();
    const laterBidder = randomUUID();
    const timeoutBidder = randomUUID();
    const skuId = randomUUID();
    await db.query(
      `INSERT INTO auctions (id,product_id,sku_id,seller_id,starting_price,
         bid_increment,start_at,end_at,status)
       VALUES ($1,$4,$7,$8,100,10,$9,$10,'ACTIVE'),
              ($2,$5,$7,$8,100,10,$9,$10,'ACTIVE'),
              ($3,$6,$7,$8,100,10,$9,$10,'ACTIVE')`,
      [
        auctionIds[0],
        auctionIds[1],
        auctionIds[2],
        productIds[0],
        productIds[1],
        productIds[2],
        skuId,
        sellerId,
        new Date(endedAt.getTime() - 60_000),
        endedAt,
      ],
    );
    await db.query(
      `INSERT INTO bids (auction_id,bidder_id,amount,placed_at,idempotency_key)
       VALUES ($1,$2,115,$4,'earlier'),($1,$3,115,$5,'later'),
              ($6,$7,120,$8,'no-address')`,
      [
        auctionIds[0],
        earlierBidder,
        laterBidder,
        new Date(endedAt.getTime() - 20_000),
        new Date(endedAt.getTime() - 10_000),
        auctionIds[1],
        timeoutBidder,
        new Date(endedAt.getTime() - 5_000),
      ],
    );

    const config = {
      get: (key: string) =>
        ({
          AUCTION_SCHEDULER_BATCH_SIZE: '100',
          AUCTION_PAYMENT_DEADLINE_HOURS: '24',
        })[key],
    } as ConfigService;
    const scheduler = new AuctionSchedulerService(
      db,
      config,
      new AuctionSchedulerMetricsService(),
    );
    await expect(scheduler.processDueAuctions(endedAt)).resolves.toEqual({
      started: 0,
      ended: 3,
    });
    await scheduler.processDueAuctions(endedAt);

    const settled = (await db.query(
      `SELECT a.status,a.winner_id,a.final_price,s.id AS settlement_id,s.status AS settlement_status
       FROM auctions a JOIN auction_settlements s ON s.auction_id=a.id
       WHERE a.id=$1`,
      [auctionIds[0]],
    )) as Array<Record<string, unknown>>;
    expect(settled[0]).toMatchObject({
      status: 'SETTLED',
      winner_id: earlierBidder,
      final_price: '115.00',
      settlement_status: 'AWAITING_ORDER',
    });
    expect(
      await db.query('SELECT id FROM auction_settlements WHERE auction_id=$1', [
        auctionIds[0],
      ]),
    ).toHaveLength(1);

    const consumer = new AuctionSettlementConsumerService(
      db,
      { onDisconnect: () => () => undefined } as unknown as RabbitMQConnection,
      { close: async () => undefined } as never,
      { get: () => 'false' } as ConfigService,
    );
    const orderCreated: EventEnvelope = {
      eventId: randomUUID(),
      eventType: 'OrderCreated',
      eventVersion: 1,
      producer: 'commerce-service',
      timestamp: new Date().toISOString(),
      traceId: randomUUID(),
      payload: {
        orderId,
        source: { type: 'AUCTION', auctionId: auctionIds[0] },
      },
    };
    await consumer.handleEnvelope(orderCreated);
    const orderPaid: EventEnvelope = {
      ...orderCreated,
      eventId: randomUUID(),
      eventType: 'OrderPaid',
      payload: { orderId, paidAt: new Date().toISOString() },
    };
    await consumer.handleEnvelope(orderPaid);
    const paid = await db.query(
      'SELECT status FROM auction_settlements WHERE auction_id=$1',
      [auctionIds[0]],
    );
    expect(paid[0].status).toBe('PAID');

    const firstRelay = { processed: 0, succeeded: 0, failed: 0 };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await relay.relayBatch(50, 5);
      firstRelay.processed += result.processed;
      firstRelay.succeeded += result.succeeded;
      firstRelay.failed += result.failed;
    }
    expect(firstRelay).toEqual({ processed: 9, succeeded: 9, failed: 0 });
    const firstEvents: Array<Record<string, unknown>> = [];
    for (;;) {
      const message = await channel.get(queue, { noAck: true });
      if (!message) break;
      firstEvents.push(
        JSON.parse(message.content.toString('utf8')) as Record<string, unknown>,
      );
    }
    expect(firstEvents.map((event) => event.eventType)).toEqual(
      expect.arrayContaining([
        'AuctionEnded',
        'AuctionWon',
        'AuctionFailed',
        'AuctionSettled',
      ]),
    );
    expect(
      firstEvents
        .filter(
          (event) =>
            (event.payload as Record<string, unknown>).auctionId ===
            auctionIds[0],
        )
        .map((event) => event.eventType),
    ).toEqual(['AuctionEnded', 'AuctionWon', 'AuctionSettled']);

    await scheduler.processDueAuctions(paymentDeadline);
    const timedOut = await db.query(
      'SELECT status FROM auction_settlements WHERE auction_id=$1',
      [auctionIds[1]],
    );
    expect(timedOut[0].status).toBe('PAYMENT_TIMEOUT');
    const wonEvent = firstEvents.find(
      (event) =>
        event.eventType === 'AuctionWon' &&
        (event.payload as Record<string, unknown>).auctionId === auctionIds[0],
    );
    expect(wonEvent?.payload).toMatchObject({
      auctionId: auctionIds[0],
      winnerId: earlierBidder,
      skuId,
      quantity: 1,
    });
    expect(await relay.relayBatch(50, 5)).toMatchObject({
      processed: 1,
      succeeded: 1,
      failed: 0,
    });
    const timeoutMessage = await channel.get(queue, { noAck: true });
    expect(JSON.parse(timeoutMessage!.content.toString('utf8'))).toMatchObject({
      eventType: 'AuctionPaymentTimeout',
      payload: { auctionId: auctionIds[1], orderId: null, penaltyScore: 10 },
    });
  }, 30_000);
});
