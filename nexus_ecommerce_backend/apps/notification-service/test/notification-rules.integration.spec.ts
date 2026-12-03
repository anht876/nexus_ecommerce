/**
 * NEB-73 integration tests: event-to-notification rules against real
 * PostgreSQL (dedicated nexus_test_notification database) and real RabbitMQ
 * (unique per-run queue names). Verifies what mock-only tests cannot:
 * - the real consumer + registry + claim transaction produce notification rows
 *   for the ACTIVE rules (Outbid, AuctionWon, OrderPaid) with rendered
 *   title/content, one row per recipient x channel;
 * - post-commit dispatch: rows are delivered through the adapters only AFTER
 *   the claim transaction committed (delivery_attempts + status transitions);
 * - dedup: redelivery of the same eventId creates nothing new, and the real
 *   uq_notifications_event_user_channel constraint rejects a duplicate
 *   (event, recipient, channel) insert;
 * - a dispatch failure leaves the notification PENDING while the event stays
 *   acked (NEB-77 owns the retry);
 * - NEEDS CONFIRMATION stub events (e.g. OrderCompleted) have no handler and
 *   are dead-lettered for replay instead of producing guessed notifications.
 *
 * Channel adapters are in-test fakes: provider behavior (SendGrid/FCM) is
 * proven by the NEB-75/NEB-76 suites; this suite proves the rules engine, the
 * real DB constraints and the real broker path.
 *
 * Required configuration (no credentials are invented):
 *   NOTIFICATION_DATABASE_URL or COMMERCE_DATABASE_URL -> postgres URL used to
 *   derive postgresql://.../nexus_test_notification
 *   RABBITMQ_URL (optional, default amqp://guest:guest@localhost:5672)
 *
 * Safety: the test database is only created/dropped when its URL points at a
 * local host AND the database name is exactly nexus_test_notification. Broker
 * cleanup only deletes resources whose names contain this run's RUN_ID.
 */
import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Load the repo-root .env BEFORE any config resolution below (explicit path:
// the suite may run from any cwd). Does not override existing variables.
loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

import { randomUUID } from 'node:crypto';
import amqplib from 'amqplib';
import pg from 'pg';
import type { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRoutingKey } from '@nexus/event-bus';
import {
  DEFAULT_RETRY_PROFILE,
  EXCHANGE_EVENTS,
  RabbitMQConnection,
  RabbitMQConsumer,
  RabbitMQPublisher,
  declareTopology,
  dlqQueue,
  dlxExchange,
  retryExchange,
  retryQueue,
} from '@nexus/rabbitmq';
import type {
  ChannelAdapter,
  ChannelSendRequest,
  ChannelSendResult,
} from '../src/channels/channel-adapter.interface.js';
import { ChannelAdapterRegistry } from '../src/channels/channel-registry.js';
import { NotificationDispatchService } from '../src/channels/dispatch.service.js';
import { ChannelRoutingService } from '../src/channels/routing.service.js';
import { NotificationHandlerRegistry } from '../src/consumer/handler-registry.js';
import { NotificationConsumerService } from '../src/consumer/notification-consumer.service.js';
import { ProcessedMessagesRepository } from '../src/consumer/processed-messages.repository.js';
import { createNotificationDataSource } from '../src/database/data-source.js';
import {
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationTestDatabaseUrl,
} from '../src/database/database-url.js';
import {
  ensureDatabaseExists,
  runMigrationsCommand,
} from '../src/database/runner.js';
import type { DeviceTokensService } from '../src/device-tokens/device-tokens.service.js';
import { PreferencesService } from '../src/preferences/preferences.service.js';
import { NotificationRuleHandler } from '../src/rules/notification-rule-handler.js';
import { ACTIVE_NOTIFICATION_RULES } from '../src/rules/notification-rules.js';
import { NotificationRulesService } from '../src/rules/notification-rules.service.js';
import type { DataSource } from 'typeorm';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const RUN_ID = `${Date.now()}-${process.pid}`;
const QUEUE = `notification-test-${RUN_ID}.rules`;
const OUTBID_RK = buildRoutingKey('auction', 'Outbid');
const AUCTION_WON_RK = buildRoutingKey('auction', 'AuctionWon');
const ORDER_COMPLETED_RK = buildRoutingKey('commerce', 'OrderCompleted');
const ORDER_PAID_RK = buildRoutingKey('commerce', 'OrderPaid');

/** Hard safety gate: only the local dedicated test database is ever touched. */
function assertSafeTestTarget(url: string): void {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !LOCAL_HOSTS.has(parsed.hostname) ||
    dbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `NEB-73 integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
    );
  }
}

function testDatabaseUrl(): string | undefined {
  try {
    return resolveNotificationTestDatabaseUrl(process.env);
  } catch {
    return undefined;
  }
}

const DB_URL = testDatabaseUrl();
if (DB_URL !== undefined) assertSafeTestTarget(DB_URL);

const RABBIT_URL =
  process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';

async function pingRabbit(url: string): Promise<boolean> {
  try {
    const conn = await amqplib.connect(url);
    await conn.close();
    return true;
  } catch {
    return false;
  }
}

async function pingPostgres(url: string): Promise<boolean> {
  let pool: { end(): Promise<void> } | undefined;
  try {
    const parsed = new URL(url);
    parsed.pathname = '/postgres';
    const probe = new pg.Pool({
      connectionString: parsed.toString(),
      connectionTimeoutMillis: 5000,
      max: 1,
    });
    pool = probe;
    await probe.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool?.end().catch(() => undefined);
  }
}

const pgAvailable = DB_URL !== undefined && (await pingPostgres(DB_URL));
const rabbitAvailable = await pingRabbit(RABBIT_URL);
const available = pgAvailable && rabbitAvailable;

async function dropTestDatabase(url: string): Promise<void> {
  assertSafeTestTarget(url);
  const parsed = new URL(url);
  parsed.pathname = '/postgres';
  const pool = new pg.Pool({
    connectionString: parsed.toString(),
    connectionTimeoutMillis: 7000,
    max: 1,
  });
  try {
    await pool.query(`DROP DATABASE IF EXISTS "${NOTIFICATION_TEST_DB_NAME}"`);
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function waitFor(
  condition: () => Promise<boolean> | boolean,
  timeoutMs = 15000,
  intervalMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) {
      throw new Error(`waitFor timed out after ${timeoutMs}ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

function outbidMessage(previousBidderId: string): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    eventId: randomUUID(),
    eventType: 'Outbid',
    eventVersion: 1,
    producer: 'auction-service',
    timestamp: now,
    traceId: `trace-${randomUUID()}`,
    payload: {
      auctionId: randomUUID(),
      previousBidderId,
      previousBidAmount: '500000',
      newBidAmount: '510000',
      outbidAt: now,
      currency: 'VND',
    },
  };
}

function auctionWonMessage(
  winnerId: string,
  sellerId: string,
): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    eventId: randomUUID(),
    eventType: 'AuctionWon',
    eventVersion: 1,
    producer: 'auction-service',
    timestamp: now,
    traceId: `trace-${randomUUID()}`,
    payload: {
      auctionId: randomUUID(),
      winnerId,
      sellerId,
      finalPrice: '1500000',
      endedAt: now,
      paymentDeadline: '2026-11-06T08:00:00.000Z',
      currency: 'VND',
    },
  };
}

function orderPaidMessage(buyerId: string): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    eventId: randomUUID(),
    eventType: 'OrderPaid',
    eventVersion: 1,
    producer: 'commerce-service',
    timestamp: now,
    traceId: `trace-${randomUUID()}`,
    payload: {
      orderId: `ORD-${randomUUID()}`,
      buyerId,
      amount: '990000',
      currency: 'VND',
      paymentMethod: 'STRIPE',
      transactionRef: `tx-${randomUUID()}`,
      paidAt: now,
    },
  };
}

interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  channel: string;
  status: string;
  title: string | null;
  content: string;
  source_event_id: string;
  trace_id: string | null;
  sent_at: Date | null;
  read_at: Date | null;
}

describe('NEB-73 event-to-notification rules (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let adminChannel: amqplib.Channel;
  let service: NotificationConsumerService;
  let preferences: PreferencesService;

  /** Fake-adapter behavior switch (per test). */
  let adapterMode: 'sent' | 'fail-transient' = 'sent';
  const adapterRequests: ChannelSendRequest[] = [];

  const envMap: Record<string, string> = {
    NOTIFICATION_CONSUMER_ENABLED: 'true',
    NOTIFICATION_QUEUE: QUEUE,
    TRANSACTIONAL_NOTIFICATION_MANDATORY: 'true',
    EMAIL_NOTIFICATION_ENABLED: 'true',
    PUSH_NOTIFICATION_ENABLED: 'true',
  };
  const config = {
    get: (key: string) => envMap[key],
  } as unknown as ConfigService;

  function fakeAdapter(channel: 'EMAIL' | 'PUSH'): ChannelAdapter {
    return {
      channel,
      send: async (request: ChannelSendRequest): Promise<ChannelSendResult> => {
        adapterRequests.push(request);
        if (adapterMode === 'fail-transient') {
          return { deviceResults: [], errorCode: 'UNAVAILABLE' };
        }
        return {
          deviceResults: [
            {
              targetId: request.notificationId,
              correlationKey: `fake-${channel.toLowerCase()}`,
              status: 'SENT',
              errorCode: null,
            },
          ],
          errorCode: null,
        };
      },
    };
  }

  async function publish(
    message: Record<string, unknown>,
    routingKey: string,
  ): Promise<void> {
    await publisher.publish(
      EXCHANGE_EVENTS,
      routingKey,
      Buffer.from(JSON.stringify(message)),
    );
  }

  async function queueDepth(queue: string): Promise<number> {
    const status = await adminChannel.checkQueue(queue);
    return status.messageCount;
  }

  async function notificationsFor(eventId: string): Promise<NotificationRow[]> {
    return (await db.query(
      `SELECT id, user_id, type, channel, status, title, content, source_event_id, trace_id, sent_at, read_at
       FROM notifications WHERE source_event_id = $1
       ORDER BY user_id, channel`,
      [eventId],
    )) as unknown as NotificationRow[];
  }

  async function countProcessed(eventId: string): Promise<number> {
    const rows = (await db.query(
      `SELECT COUNT(*)::int AS count FROM processed_messages WHERE message_id = $1 AND consumer_name = $2`,
      [eventId, QUEUE],
    )) as unknown as Array<{ count: number }>;
    return rows[0].count;
  }

  async function attemptsFor(
    notificationId: string,
  ): Promise<
    Array<{ attempt_no: number; status: string; error_code: string | null }>
  > {
    return (await db.query(
      `SELECT attempt_no, status, error_code FROM delivery_attempts
       WHERE notification_id = $1 ORDER BY attempt_no`,
      [notificationId],
    )) as unknown as Array<{
      attempt_no: number;
      status: string;
      error_code: string | null;
    }>;
  }

  beforeAll(async () => {
    // Fail loudly instead of skipping: a green run must mean a real run.
    if (!available) {
      throw new Error(
        `NEB-73 integration cannot run: PostgreSQL reachable=${pgAvailable} (url configured=${
          DB_URL !== undefined
        }), RabbitMQ reachable=${rabbitAvailable}. Configure NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) in the repo-root .env and start both services (docker compose up -d), then re-run.`,
      );
    }
    await ensureDatabaseExists(DB_URL!);
    dbSetupDone = true;
    await runMigrationsCommand(DB_URL!);
    db = createNotificationDataSource(DB_URL!);
    await db.initialize();

    connection = new RabbitMQConnection(RABBIT_URL);
    publisher = new RabbitMQPublisher(connection);
    adminChannel = await connection.createChannel();
    await declareTopology(adminChannel, [
      {
        service: 'notification-service-test',
        queue: QUEUE,
        routingKeys: [
          OUTBID_RK,
          AUCTION_WON_RK,
          ORDER_COMPLETED_RK,
          ORDER_PAID_RK,
        ],
        retryProfile: DEFAULT_RETRY_PROFILE,
      },
    ]);

    // Real service graph: preferences -> routing -> rules engine -> dispatch,
    // driven by the real consumer over the real broker. Only the channel
    // adapters are faked (provider suites cover the real ones).
    preferences = new PreferencesService(db, config);
    const routing = new ChannelRoutingService(preferences);
    const rules = new NotificationRulesService(routing);
    const registry = new ChannelAdapterRegistry([
      fakeAdapter('EMAIL'),
      fakeAdapter('PUSH'),
    ]);
    const deviceTokens = {
      listForSend: async () => [],
    } as unknown as DeviceTokensService;
    const dispatch = new NotificationDispatchService(
      db,
      registry,
      deviceTokens,
      config,
    );
    const handlers = ACTIVE_NOTIFICATION_RULES.map(
      (rule) => new NotificationRuleHandler(rule, rules, dispatch),
    );
    service = new NotificationConsumerService(
      config,
      new RabbitMQConsumer(connection, publisher),
      connection,
      new NotificationHandlerRegistry(handlers),
      new ProcessedMessagesRepository(db),
    );
    await service.onApplicationBootstrap();
  });

  afterAll(async () => {
    if (adminChannel?.open) {
      const perRunQueues = [
        QUEUE,
        dlqQueue(QUEUE),
        ...DEFAULT_RETRY_PROFILE.delaysMs.map((ms) => retryQueue(QUEUE, ms)),
      ];
      for (const queue of perRunQueues) {
        await adminChannel.deleteQueue(queue).catch(() => undefined);
      }
      await adminChannel
        .deleteExchange(retryExchange(QUEUE))
        .catch(() => undefined);
      await adminChannel
        .deleteExchange(dlxExchange(QUEUE))
        .catch(() => undefined);
    }
    await service?.onApplicationShutdown().catch(() => undefined);
    await connection?.close().catch(() => undefined);
    await db?.destroy().catch(() => undefined);
    if (DB_URL && dbSetupDone) {
      await dropTestDatabase(DB_URL).catch(() => undefined);
    }
  });

  it('Outbid creates one notification per channel for the outbid bidder and dispatches after commit', async () => {
    const bidderId = randomUUID();
    const message = outbidMessage(bidderId);
    const payload = message.payload as Record<string, unknown>;
    await publish(message, OUTBID_RK);

    await waitFor(
      async () =>
        (await notificationsFor(message.eventId as string)).length === 2,
    );
    await waitFor(async () => {
      const rows = await notificationsFor(message.eventId as string);
      return rows.length === 2 && rows.every((row) => row.status === 'SENT');
    });
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);

    const rows = await notificationsFor(message.eventId as string);
    for (const row of rows) {
      expect(row.user_id).toBe(bidderId);
      expect(row.type).toBe('AUCTION_ACTIVITY');
      expect(row.title).toBe('Bạn đã bị vượt giá');
      expect(row.content).toContain(payload.auctionId as string);
      expect(row.content).toContain('510000 VND');
      expect(row.trace_id).toBe(message.traceId);
      expect(row.sent_at).not.toBeNull();
      // Dispatch ran post-commit: one attempt per notification, SENT.
      const attempts = await attemptsFor(row.id);
      expect(attempts).toEqual([
        { attempt_no: 1, status: 'SENT', error_code: null },
      ]);
    }
    expect(rows.map((row) => row.channel).sort()).toEqual(['EMAIL', 'PUSH']);
    expect(await countProcessed(message.eventId as string)).toBe(1);
  });

  it('AuctionWon notifies BOTH winner and seller (one event -> multiple recipients x channels)', async () => {
    const winnerId = randomUUID();
    const sellerId = randomUUID();
    const message = auctionWonMessage(winnerId, sellerId);
    await publish(message, AUCTION_WON_RK);

    await waitFor(
      async () =>
        (await notificationsFor(message.eventId as string)).length === 4,
    );

    const rows = await notificationsFor(message.eventId as string);
    const winnerRows = rows.filter((row) => row.user_id === winnerId);
    const sellerRows = rows.filter((row) => row.user_id === sellerId);
    expect(winnerRows).toHaveLength(2);
    expect(sellerRows).toHaveLength(2);
    for (const row of rows) expect(row.type).toBe('AUCTION_WON');
    // The winner content carries the payment deadline; the seller content does not.
    for (const row of winnerRows) {
      expect(row.content).toContain('2026-11-06T08:00:00.000Z');
      expect(row.title).toBe('Chúc mừng bạn thắng đấu giá');
    }
    for (const row of sellerRows) {
      expect(row.content).not.toContain('2026-11-06T08:00:00.000Z');
      expect(row.title).toBe('Phiên đấu giá của bạn đã kết thúc');
    }
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
  });

  it('OrderPaid creates a PAYMENT notification for the buyer', async () => {
    const buyerId = randomUUID();
    const message = orderPaidMessage(buyerId);
    await publish(message, ORDER_PAID_RK);

    await waitFor(
      async () =>
        (await notificationsFor(message.eventId as string)).length === 2,
    );
    const rows = await notificationsFor(message.eventId as string);
    for (const row of rows) {
      expect(row.user_id).toBe(buyerId);
      expect(row.type).toBe('PAYMENT');
      expect(row.title).toBe('Thanh toán thành công');
      expect(row.content).toContain('990000 VND');
    }
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
  });

  it('honors a per-channel opt-out: disabled AUCTION_ACTIVITY push creates only the EMAIL row', async () => {
    const bidderId = randomUUID();
    await preferences.updatePreferences(bidderId, [
      { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
    ]);
    const message = outbidMessage(bidderId);
    await publish(message, OUTBID_RK);

    await waitFor(
      async () =>
        (await notificationsFor(message.eventId as string)).length === 1,
    );
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
    // Give a (wrong) second insert time to appear.
    await new Promise((resolve) => setTimeout(resolve, 300));

    const rows = await notificationsFor(message.eventId as string);
    expect(rows).toHaveLength(1);
    expect(rows[0].channel).toBe('EMAIL');
  });

  it('redelivery of the same eventId creates no duplicate notifications', async () => {
    const bidderId = randomUUID();
    const message = outbidMessage(bidderId);
    await publish(message, OUTBID_RK);
    await waitFor(
      async () =>
        (await notificationsFor(message.eventId as string)).length === 2,
    );

    await publish(message, OUTBID_RK);
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(await countProcessed(message.eventId as string)).toBe(1);
    expect(await notificationsFor(message.eventId as string)).toHaveLength(2);
  });

  it('enforces the real uq_notifications_event_user_channel constraint', async () => {
    const rows = await db.query(
      `SELECT source_event_id, user_id, channel FROM notifications
       WHERE source_event_id IS NOT NULL LIMIT 1`,
    );
    const row = (rows as unknown as NotificationRow[])[0];
    expect(row).toBeTruthy();

    await expect(
      db.query(
        `INSERT INTO notifications (user_id, type, channel, status, content, source_event_id)
         VALUES ($1, 'AUCTION_ACTIVITY', $2, 'PENDING', 'duplicate', $3)`,
        [row.user_id, row.channel, row.source_event_id],
      ),
    ).rejects.toThrow(/uq_notifications_event_user_channel/);

    // NULL source_event_id rows never conflict (manual/system notifications).
    await db.query(
      `INSERT INTO notifications (user_id, type, channel, status, content)
       VALUES ($1, 'TEST', 'EMAIL', 'PENDING', 'manual without source event')`,
      [row.user_id],
    );
  });

  it('a dispatch failure leaves the notification PENDING while the event stays acked (NEB-77 owns the retry)', async () => {
    adapterMode = 'fail-transient';
    try {
      const bidderId = randomUUID();
      const message = outbidMessage(bidderId);
      await publish(message, OUTBID_RK);

      await waitFor(
        async () =>
          (await notificationsFor(message.eventId as string)).length === 2,
      );
      await waitFor(async () => (await queueDepth(QUEUE)) === 0);
      await waitFor(
        async () => (await countProcessed(message.eventId as string)) === 1,
      );
      // Let a (wrong) consumer retry surface before asserting.
      await new Promise((resolve) => setTimeout(resolve, 300));

      const rows = await notificationsFor(message.eventId as string);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.status).toBe('PENDING');
        expect(row.sent_at).toBeNull();
        const attempts = await attemptsFor(row.id);
        expect(attempts).toEqual([
          { attempt_no: 1, status: 'FAILED', error_code: 'UNAVAILABLE' },
        ]);
      }
      // The committed event was NOT retried or dead-lettered by the consumer.
      expect(await countProcessed(message.eventId as string)).toBe(1);
      expect(await queueDepth(dlqQueue(QUEUE))).toBe(0);
    } finally {
      adapterMode = 'sent';
    }
  });

  it('dead-letters a NEEDS CONFIRMATION stub event (OrderCompleted): no handler, no guessed notifications', async () => {
    const message = {
      eventId: randomUUID(),
      eventType: 'OrderCompleted',
      eventVersion: 1,
      producer: 'commerce-service',
      timestamp: new Date().toISOString(),
      traceId: `trace-${randomUUID()}`,
      payload: { orderId: randomUUID() },
    };
    await publish(message, ORDER_COMPLETED_RK);

    await waitFor(async () => (await queueDepth(dlqQueue(QUEUE))) >= 1);
    const got = await adminChannel.get(dlqQueue(QUEUE), { noAck: true });
    expect(got).toBeTruthy();
    const body = JSON.parse(got!.content.toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(body.eventId).toBe(message.eventId);
    expect((got!.properties.headers ?? {})['x-dead-letter-reason']).toBe(
      'HANDLER_REJECTED',
    );
    expect(await notificationsFor(message.eventId)).toHaveLength(0);
    expect(await countProcessed(message.eventId)).toBe(0);
  });

  it('passes the stored title through dispatch to the channel adapters', async () => {
    const bidderId = randomUUID();
    const message = outbidMessage(bidderId);
    const before = adapterRequests.length;
    await publish(message, OUTBID_RK);

    await waitFor(async () => {
      const rows = await notificationsFor(message.eventId as string);
      return rows.length === 2 && rows.every((row) => row.status === 'SENT');
    });
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);

    const requests = adapterRequests.slice(before);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    for (const request of requests) {
      expect(request.title).toBe('Bạn đã bị vượt giá');
      expect(request.traceId).toBe(message.traceId);
    }
  });
});
