import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import amqplib from 'amqplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { RabbitMQConnection, RabbitMQPublisher } from '@nexus/rabbitmq';
import {
  AUCTION_MANUAL_DB_NAME,
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
} from '../src/database/database-url.js';
import { createAuctionDataSource } from '../src/database/data-source.js';
import { AuctionServiceService } from '../src/auction-service.service.js';
import { AuctionServiceController } from '../src/auction-service.controller.js';
import { JwtAuthGuard } from '../src/jwt-auth.guard.js';
import { PrivilegeGuard } from '../src/privilege.guard.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { AuctionSchedulerService } from '../src/scheduler/auction-scheduler.service.js';
import { AuctionSchedulerMetricsService } from '../src/scheduler/auction-scheduler-metrics.service.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error('Auction bid integration tests refuse NODE_ENV=production.');
}

const manualUrl = resolveAuctionDatabaseUrl();
const parsedManualUrl = new URL(manualUrl);
if (
  !['localhost', '127.0.0.1', '::1'].includes(parsedManualUrl.hostname) ||
  parsedManualUrl.pathname.replace(/^\/+/, '') !== AUCTION_MANUAL_DB_NAME
) {
  throw new Error(
    `Bid integration tests require local ${AUCTION_MANUAL_DB_NAME}.`,
  );
}
const testUrl = new URL(manualUrl);
testUrl.pathname = `/${AUCTION_TEST_DB_NAME}`;
const maintenanceUrl = new URL(manualUrl);
maintenanceUrl.pathname = '/postgres';
const rabbitUrl = process.env.RABBITMQ_URL;
if (!rabbitUrl) {
  throw new Error('Set RABBITMQ_URL for Auction bid integration tests.');
}

const exchange = process.env.RABBITMQ_EXCHANGE ?? 'nexus.events';
const config = {
  get: (key: string) => (key === 'RABBITMQ_EXCHANGE' ? exchange : undefined),
} as ConfigService;
const queue = `auction-bid-it-${randomUUID()}`;
const auctionIds: string[] = [];
const received: Array<Record<string, unknown>> = [];

interface AuctionOptions {
  endInMinutes?: number;
  currentHighestBid?: string | null;
  highestBidderId?: string | null;
  extensionCount?: number;
}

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
    if (result.length === 0) {
      await admin.query(`CREATE DATABASE "${AUCTION_TEST_DB_NAME}"`);
    }
  } finally {
    await admin.destroy();
  }
}

describe('Auction bid placement (PostgreSQL + RabbitMQ integration)', () => {
  let db: DataSource;
  let broker: amqplib.ChannelModel;
  let channel: amqplib.Channel;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;

  beforeAll(async () => {
    await ensureTestDatabase();
    db = createAuctionDataSource(testUrl.toString());
    await db.initialize();
    await db.runMigrations();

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
    await channel.bindQueue(queue, exchange, 'auction.BidPlaced');
    await channel.bindQueue(queue, exchange, 'auction.Outbid');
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
    if (db?.isInitialized) {
      if (auctionIds.length) {
        await db.query(
          'DELETE FROM outbox WHERE aggregate_id=ANY($1::text[])',
          [auctionIds],
        );
        await db.query('DELETE FROM auctions WHERE id=ANY($1::uuid[])', [
          auctionIds,
        ]);
      }
      await db.destroy();
    }
    await channel?.deleteQueue(queue).catch(() => undefined);
    await channel?.close().catch(() => undefined);
    await broker?.close().catch(() => undefined);
    await connection?.close().catch(() => undefined);
  }, 30000);

  async function createActiveAuction(options: AuctionOptions = {}) {
    const id = randomUUID();
    auctionIds.push(id);
    await db.query(
      `INSERT INTO auctions
         (id, product_id, seller_id, starting_price, bid_increment,
          current_highest_bid, highest_bidder_id, extension_count,
          start_at, end_at, status, visibility)
       VALUES($1, $2, $3, 100.00, 10.00, $4::numeric, $5, $6,
              now()-interval '1 minute',
              now()+($7::integer * interval '1 minute'), 'ACTIVE', 'PUBLIC')`,
      [
        id,
        randomUUID(),
        randomUUID(),
        options.currentHighestBid ?? null,
        options.highestBidderId ?? null,
        options.extensionCount ?? 0,
        options.endInMinutes ?? 60,
      ],
    );
    return id;
  }

  function service(eligibility = { assertEligible: async () => undefined }) {
    return new AuctionServiceService(db, config, eligibility);
  }

  async function waitForReceived(
    predicate: (event: Record<string, unknown>) => boolean,
  ): Promise<Record<string, unknown>> {
    const deadline = Date.now() + 5000;
    while (!received.some(predicate) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const event = received.find(predicate);
    if (!event) throw new Error('Timed out waiting for the expected event.');
    return event;
  }

  it('commits bid, auction version and outbox event, then publishes to RabbitMQ', async () => {
    const auctionId = await createActiveAuction();
    const bidderId = randomUUID();
    const bid = await service().placeBid(
      auctionId,
      { id: bidderId, permissions: ['AUCTION.BID'], roles: ['Buyer'] },
      '110',
      randomUUID(),
    );

    const [auction] = await db.query(
      'SELECT current_highest_bid, highest_bidder_id, version FROM auctions WHERE id=$1',
      [auctionId],
    );
    const outbox = await db.query(
      `SELECT payload FROM outbox WHERE aggregate_id=$1 AND event_type='BidPlaced'`,
      [auctionId],
    );
    expect(auction).toMatchObject({
      current_highest_bid: '110.00',
      highest_bidder_id: bidderId,
      version: 2,
    });
    expect(outbox).toHaveLength(1);
    const outboxPayload =
      typeof outbox[0].payload === 'string'
        ? JSON.parse(outbox[0].payload)
        : outbox[0].payload;
    expect(outboxPayload).toMatchObject({
      auctionId,
      bidId: bid.id,
      bidderId,
      amount: '110.00',
      currency: 'VND',
    });

    const relay = new OutboxRelayService(db, publisher, config);
    const relayed = await relay.relayBatch();
    const published = await waitForReceived(
      (event) =>
        event.eventType === 'BidPlaced' &&
        (event.payload as Record<string, unknown>)?.auctionId === auctionId,
    );
    expect(relayed.succeeded).toBe(1);
    expect(published).toMatchObject({
      eventType: 'BidPlaced',
      payload: { auctionId, bidId: bid.id, amount: '110.00', currency: 'VND' },
    });
  }, 15000);

  it('writes and publishes Outbid only when a different bidder takes the lead', async () => {
    const previousBidderId = randomUUID();
    const auctionId = await createActiveAuction({
      currentHighestBid: '120.00',
      highestBidderId: previousBidderId,
    });
    const bidderId = randomUUID();
    await service().placeBid(
      auctionId,
      { id: bidderId, permissions: ['AUCTION.BID'], roles: ['Buyer'] },
      '130',
      randomUUID(),
    );
    const events = await db.query(
      `SELECT event_type, payload FROM outbox WHERE aggregate_id=$1 ORDER BY created_at, id`,
      [auctionId],
    );
    expect(events).toHaveLength(2);
    expect(
      events.map((event: { event_type: string }) => event.event_type),
    ).toEqual(expect.arrayContaining(['BidPlaced', 'Outbid']));
    const outbidRow = events.find(
      (event: { event_type: string }) => event.event_type === 'Outbid',
    );
    const outbidPayload =
      typeof outbidRow.payload === 'string'
        ? JSON.parse(outbidRow.payload)
        : outbidRow.payload;
    expect(outbidPayload).toMatchObject({
      auctionId,
      previousBidderId,
      previousBidAmount: '120.00',
      newBidAmount: '130.00',
      currency: 'VND',
    });

    const relay = new OutboxRelayService(db, publisher, config);
    await relay.relayBatch();
    const published = await waitForReceived(
      (event) =>
        event.eventType === 'Outbid' &&
        (event.payload as Record<string, unknown>)?.auctionId === auctionId,
    );
    expect(published.payload).toMatchObject({
      auctionId,
      previousBidderId,
      previousBidAmount: '120.00',
      newBidAmount: '130.00',
      currency: 'VND',
    });

    const selfRaiseAuction = await createActiveAuction({
      currentHighestBid: '120.00',
      highestBidderId: bidderId,
    });
    await service().placeBid(
      selfRaiseAuction,
      { id: bidderId, permissions: ['AUCTION.BID'], roles: ['Buyer'] },
      '130',
      randomUUID(),
    );
    const selfRaiseEvents = await db.query(
      'SELECT event_type FROM outbox WHERE aggregate_id=$1',
      [selfRaiseAuction],
    );
    expect(
      selfRaiseEvents.map((event: { event_type: string }) => event.event_type),
    ).toEqual(['BidPlaced']);
  }, 15000);

  it('extends the end time by five minutes in the trigger window and scheduler honors the new end', async () => {
    const auctionId = await createActiveAuction({ endInMinutes: 4 });
    const [before] = await db.query('SELECT end_at FROM auctions WHERE id=$1', [
      auctionId,
    ]);
    await service().placeBid(
      auctionId,
      { id: randomUUID(), permissions: ['AUCTION.BID'], roles: ['Buyer'] },
      '110',
      randomUUID(),
    );
    const [after] = await db.query(
      'SELECT end_at, extension_count FROM auctions WHERE id=$1',
      [auctionId],
    );
    const originalEnd = new Date(before.end_at).getTime();
    const extendedEnd = new Date(after.end_at).getTime();
    expect(extendedEnd - originalEnd).toBeGreaterThanOrEqual(4 * 60_000);
    expect(extendedEnd - originalEnd).toBeLessThan(6 * 60_000);
    expect(after.extension_count).toBe(1);

    const scheduler = new AuctionSchedulerService(
      db,
      config,
      new AuctionSchedulerMetricsService(),
    );
    const run = await scheduler.processDueAuctions(
      new Date(originalEnd + 1000),
    );
    const [stillActive] = await db.query(
      'SELECT status, end_at FROM auctions WHERE id=$1',
      [auctionId],
    );
    expect(run.ended).toBe(0);
    expect(stillActive.status).toBe('ACTIVE');
    expect(new Date(stillActive.end_at).getTime()).toBe(extendedEnd);
  }, 15000);

  it('does not extend outside the five-minute window or after ten extensions', async () => {
    const outsideAuction = await createActiveAuction({ endInMinutes: 6 });
    const cappedAuction = await createActiveAuction({
      endInMinutes: 4,
      extensionCount: 10,
    });
    const [outsideBefore, cappedBefore] = await Promise.all([
      db.query('SELECT end_at FROM auctions WHERE id=$1', [outsideAuction]),
      db.query('SELECT end_at FROM auctions WHERE id=$1', [cappedAuction]),
    ]);
    await Promise.all([
      service().placeBid(
        outsideAuction,
        { id: randomUUID(), permissions: ['AUCTION.BID'], roles: ['Buyer'] },
        '110',
        randomUUID(),
      ),
      service().placeBid(
        cappedAuction,
        { id: randomUUID(), permissions: ['AUCTION.BID'], roles: ['Buyer'] },
        '110',
        randomUUID(),
      ),
    ]);
    const [outsideAfter, cappedAfter] = await Promise.all([
      db.query('SELECT end_at, extension_count FROM auctions WHERE id=$1', [
        outsideAuction,
      ]),
      db.query('SELECT end_at, extension_count FROM auctions WHERE id=$1', [
        cappedAuction,
      ]),
    ]);
    expect(new Date(outsideAfter[0].end_at).getTime()).toBe(
      new Date(outsideBefore[0].end_at).getTime(),
    );
    expect(outsideAfter[0].extension_count).toBe(0);
    expect(new Date(cappedAfter[0].end_at).getTime()).toBe(
      new Date(cappedBefore[0].end_at).getTime(),
    );
    expect(cappedAfter[0].extension_count).toBe(10);
  }, 15000);

  it('replays the durable result after a service restart without another bid or event', async () => {
    const auctionId = await createActiveAuction();
    const bidderId = randomUUID();
    const idempotencyKey = randomUUID();
    const actor = {
      id: bidderId,
      permissions: ['AUCTION.BID'],
      roles: ['Buyer'],
    };
    const original = await service().placeBid(
      auctionId,
      actor,
      '110.00',
      idempotencyKey,
    );
    const restartedService = service({
      assertEligible: async () => {
        throw new Error('A replay must not need a new eligibility decision.');
      },
    });
    const replayed = await restartedService.placeBid(
      auctionId,
      actor,
      '110',
      idempotencyKey,
    );
    expect(replayed).toEqual(original);
    const bids = await db.query('SELECT id FROM bids WHERE auction_id=$1', [
      auctionId,
    ]);
    const outbox = await db.query(
      `SELECT id FROM outbox WHERE aggregate_id=$1 AND event_type='BidPlaced'`,
      [auctionId],
    );
    expect(bids).toHaveLength(1);
    expect(outbox).toHaveLength(1);
  }, 15000);

  it('uses the auction version to prevent two equal concurrent bids from both winning', async () => {
    const auctionId = await createActiveAuction();
    const bidderA = randomUUID();
    const bidderB = randomUUID();
    const [first, second] = await Promise.allSettled([
      service().placeBid(
        auctionId,
        { id: bidderA, permissions: ['AUCTION.BID'], roles: ['Buyer'] },
        '110',
        randomUUID(),
      ),
      service().placeBid(
        auctionId,
        { id: bidderB, permissions: ['AUCTION.BID'], roles: ['Buyer'] },
        '110',
        randomUUID(),
      ),
    ]);
    expect(
      [first, second].filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = [first, second].find(
      (result) => result.status === 'rejected',
    );
    expect(rejected?.status).toBe('rejected');
    if (rejected?.status === 'rejected') {
      expect(rejected.reason.getStatus()).toBe(422);
    }
    const bids = await db.query('SELECT id FROM bids WHERE auction_id=$1', [
      auctionId,
    ]);
    const [auction] = await db.query(
      'SELECT current_highest_bid, version FROM auctions WHERE id=$1',
      [auctionId],
    );
    expect(bids).toHaveLength(1);
    expect(auction).toMatchObject({
      current_highest_bid: '110.00',
      version: 2,
    });
  }, 15000);

  it('accepts one concurrent HTTP bid and rejects stale bids without losing the winning bid', async () => {
    const auctionId = await createActiveAuction();
    const bidderId = randomUUID();
    const actor = {
      id: bidderId,
      email: 'load-test@example.invalid',
      fullName: 'Auction Load Test',
      roles: ['Buyer'],
      permissions: ['AUCTION.BID'],
      sessionId: randomUUID(),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'neb70-integration-only-secret',
          signOptions: {
            issuer: 'nexus-identity-service',
            audience: 'nexus-client',
          },
        }),
      ],
      controllers: [AuctionServiceController],
      providers: [
        { provide: AuctionServiceService, useValue: service() },
        JwtAuthGuard,
        PrivilegeGuard,
      ],
    }).compile();
    const app: INestApplication = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
    const token = await moduleRef.get(JwtService).signAsync({
      sub: actor.id,
      sid: actor.sessionId,
      email: actor.email,
      fullName: actor.fullName,
      roles: actor.roles,
      permissions: actor.permissions,
    });

    try {
      const responses = await Promise.all(
        Array.from({ length: 8 }, () =>
          request(app.getHttpServer())
            .post(`/auctions/${auctionId}/bids`)
            .set('Authorization', `Bearer ${token}`)
            .set('Idempotency-Key', randomUUID())
            .send({ amount: '110' }),
        ),
      );
      expect(
        responses
          .map((response) => response.status)
          .sort((left, right) => left - right),
      ).toEqual([201, 422, 422, 422, 422, 422, 422, 422]);
      const bids = await db.query(
        'SELECT bidder_id, amount FROM bids WHERE auction_id=$1',
        [auctionId],
      );
      const [auction] = await db.query(
        'SELECT current_highest_bid, highest_bidder_id, version FROM auctions WHERE id=$1',
        [auctionId],
      );
      expect(bids).toHaveLength(1);
      expect(bids[0]).toMatchObject({ bidder_id: bidderId, amount: '110.00' });
      expect(auction).toMatchObject({
        current_highest_bid: '110.00',
        highest_bidder_id: bidderId,
        version: 2,
      });
    } finally {
      await app.close();
    }
  }, 30000);

  it('rolls back the bid and highest-price update when outbox insertion fails', async () => {
    const auctionId = await createActiveAuction();
    const triggerSuffix = randomUUID().replaceAll('-', '');
    const functionName = `reject_bid_outbox_${triggerSuffix}`;
    const triggerName = `reject_bid_outbox_trigger_${triggerSuffix}`;
    await db.query(`
      CREATE FUNCTION ${functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.event_type='BidPlaced' THEN
          RAISE EXCEPTION 'integration test outbox failure' USING ERRCODE='P0001';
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
      await expect(
        service().placeBid(
          auctionId,
          {
            id: randomUUID(),
            permissions: ['AUCTION.BID'],
            roles: ['Buyer'],
          },
          '110',
          randomUUID(),
        ),
      ).rejects.toThrow('integration test outbox failure');
      const bids = await db.query('SELECT id FROM bids WHERE auction_id=$1', [
        auctionId,
      ]);
      const [auction] = await db.query(
        'SELECT current_highest_bid, version FROM auctions WHERE id=$1',
        [auctionId],
      );
      expect(bids).toHaveLength(0);
      expect(auction).toMatchObject({ current_highest_bid: null, version: 1 });
    } finally {
      await db.query(`DROP TRIGGER IF EXISTS ${triggerName} ON outbox`);
      await db.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    }
  }, 15000);
});
