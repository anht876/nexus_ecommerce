/**
 * NEB-72 integration tests: real PostgreSQL (dedicated nexus_test_notification
 * database) and real RabbitMQ (unique per-run queue names). Verifies what
 * mock-only tests cannot: the event_logs DDL (CHECK + UNIQUE + indexes), the
 * automatic write path through the catch-all queue, redelivery idempotency,
 * retry/DLQ routing of failed log writes (never acked-and-dropped), masking
 * of sensitive payload fields at rest, and the list/detail query API.
 *
 * Configuration is read from the repo-root .env (dotenv, explicit path from
 * import.meta.url so it works no matter the runner cwd):
 *   NOTIFICATION_DATABASE_URL or COMMERCE_DATABASE_URL -> postgres URL whose
 *   host/credentials are reused to derive postgresql://.../nexus_test_notification
 *   RABBITMQ_URL (optional, default amqp://guest:guest@localhost:5672)
 *
 * This suite FAILS (never skips) when PostgreSQL/RabbitMQ or the configuration
 * are missing: a skipped integration suite must not look like a pass.
 *
 * Safety: before any connection, DB creation or migration, the resolved test
 * URL must point at a LOCAL host (localhost / 127.0.0.1 / ::1) AND the
 * database name must be exactly nexus_test_notification; otherwise the run
 * stops immediately. URLs and passwords are never logged. Broker cleanup only
 * deletes resources whose names contain this run's RUN_ID, and cleanup errors
 * fail the suite instead of being swallowed.
 */
import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Load the repo-root .env BEFORE any config resolution below. Does not
// override variables already present in the environment. Missing file is not
// an error here: the beforeAll guard fails the suite with a clear message.
loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

import { randomUUID } from 'node:crypto';
import amqplib from 'amqplib';
import pg from 'pg';
import type { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRoutingKey } from '@nexus/event-bus';
import {
  DEFAULT_RETRY_PROFILE,
  DefaultBrokerAvailabilityGate,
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
import { EventLogConsumerService } from '../src/event-log/event-log-consumer.service.js';
import { EventLogService } from '../src/event-log/event-log.service.js';
import { NotificationEventPublisher } from '../src/outbox/notification-event-publisher.js';
import { NotificationOutboxService } from '../src/outbox/notification-outbox.service.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { BrokerMetricsService } from '../src/broker-health/broker-metrics.service.js';
import { createNotificationDataSource } from '../src/database/data-source.js';
import {
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationTestDatabaseUrl,
} from '../src/database/database-url.js';
import {
  ensureDatabaseExists,
  runMigrationsCommand,
} from '../src/database/runner.js';
import type { DataSource } from 'typeorm';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const RUN_ID = `${Date.now()}-${process.pid}`;
const EVENT_LOG_QUEUE_RUN = `notification-test-${RUN_ID}.event-log`;
const ORDER_COMPLETED_RK = buildRoutingKey('commerce', 'OrderCompleted');
const AUCTION_ENDED_RK = buildRoutingKey('auction', 'AuctionEnded');

/**
 * Hard safety gate: only a LOCAL PostgreSQL and only the dedicated
 * nexus_test_notification database may ever be created, migrated, written to
 * or dropped by this suite. Runs before any connection is opened.
 * The message intentionally contains no credentials and no full URL.
 */
function assertSafeTestTarget(url: string): void {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !LOCAL_HOSTS.has(parsed.hostname) ||
    dbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `NEB-72 integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}". Check NOTIFICATION_DATABASE_URL / COMMERCE_DATABASE_URL in the repo-root .env.`,
    );
  }
}

/** Resolve the dedicated test DB URL; undefined when unconfigured. */
function testDatabaseUrl(): string | undefined {
  try {
    return resolveNotificationTestDatabaseUrl(process.env);
  } catch {
    return undefined;
  }
}

const DB_URL = testDatabaseUrl();
// Gate immediately after resolution, before any ping, connection or DDL.
if (DB_URL !== undefined) assertSafeTestTarget(DB_URL);

const RABBIT_URL =
  process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
/** Host only, for error messages: never include userinfo from the URL. */
const RABBIT_HOST = (() => {
  try {
    return new URL(RABBIT_URL).host;
  } catch {
    return '<invalid RABBITMQ_URL>';
  }
})();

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
  // Structural probe type: the repo ships minimal ambient types for `pg`.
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

async function dropTestDatabase(url: string): Promise<void> {
  // Second gate before the only destructive statement in this file.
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

function eventMessage(
  eventType: string,
  producer: string,
  payload: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    eventId: randomUUID(),
    eventType,
    eventVersion: 1,
    producer,
    timestamp: new Date().toISOString(),
    traceId: `trace-${randomUUID()}`,
    payload,
    ...overrides,
  };
}

interface EventLogRow {
  id: string;
  action: string;
  event_type: string;
  event_id: string;
  trace_id: string | null;
  operator: string;
  message: Record<string, unknown>;
  created_at: string;
}

/**
 * EventLogService with a one-shot failure injector: proves the retry loop of
 * the event-log queue against the real broker without stopping PostgreSQL.
 */
class FlakyEventLogService extends EventLogService {
  readonly failOnce = new Set<string>();

  override async recordReceive(
    envelope: Parameters<EventLogService['recordReceive']>[0],
  ): Promise<{ created: boolean }> {
    if (this.failOnce.has(envelope.eventId)) {
      this.failOnce.delete(envelope.eventId);
      throw new Error('integration transient persistence failure');
    }
    return super.recordReceive(envelope);
  }
}

describe('NEB-72 event logs (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let connection: RabbitMQConnection;
  let adminConnection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let adminChannel: amqplib.Channel;
  let eventLogs: FlakyEventLogService;
  let consumerService: EventLogConsumerService;
  let eventPublisher: NotificationEventPublisher;
  let relay: OutboxRelayService;

  async function publish(
    message: Record<string, unknown>,
    routingKey = ORDER_COMPLETED_RK,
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

  async function rowsFor(
    eventId: string,
    action?: string,
  ): Promise<EventLogRow[]> {
    const sql = action
      ? `SELECT * FROM event_logs WHERE event_id = $1 AND action = $2 ORDER BY created_at`
      : `SELECT * FROM event_logs WHERE event_id = $1 ORDER BY created_at`;
    const params = action ? [eventId, action] : [eventId];
    return (await db.query(sql, params)) as unknown as EventLogRow[];
  }

  beforeAll(async () => {
    // Fail loudly instead of skipping: a green run must mean a real run.
    if (!DB_URL) {
      throw new Error(
        'NEB-72 integration cannot run: NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) is not configured. Create the repo-root .env (see .env.all.example) with a LOCAL postgres URL; the suite derives nexus_test_notification from it and refuses to skip.',
      );
    }
    if (!pgAvailable) {
      throw new Error(
        'NEB-72 integration cannot run: PostgreSQL is not reachable with the configured local URL (the local account must also be allowed to CREATE/DROP the nexus_test_notification database). Credentials and URLs are never logged.',
      );
    }
    if (!rabbitAvailable) {
      throw new Error(
        `NEB-72 integration cannot run: RabbitMQ is not reachable at host "${RABBIT_HOST}". Start it with: docker compose up -d.`,
      );
    }

    // Dedicated test database: created and migrated from scratch (already
    // gated by assertSafeTestTarget at module load).
    await ensureDatabaseExists(DB_URL);
    dbSetupDone = true;
    await runMigrationsCommand(DB_URL);
    db = createNotificationDataSource(DB_URL);
    await db.initialize();

    // Per-run broker topology on unique queue names. The admin channel lives
    // on its OWN connection so queue/exchange cleanup still works after the
    // consumer service shuts down and closes its connection.
    connection = new RabbitMQConnection(RABBIT_URL);
    publisher = new RabbitMQPublisher(connection);
    adminConnection = new RabbitMQConnection(RABBIT_URL);
    adminChannel = await adminConnection.createChannel();
    await declareTopology(adminChannel, [
      {
        service: 'notification-service-event-log-test',
        queue: EVENT_LOG_QUEUE_RUN,
        routingKeys: ['#'],
        retryProfile: DEFAULT_RETRY_PROFILE,
      },
    ]);

    eventLogs = new FlakyEventLogService(db);
    const envMap: Record<string, string> = {
      EVENT_LOG_QUEUE: EVENT_LOG_QUEUE_RUN,
      // Deliberately unset NOTIFICATION_CONSUMER_ENABLED: the event-log
      // consumer must run independently of the business consumer flag.
    };
    const config = {
      get: (key: string) => envMap[key],
    } as unknown as ConfigService;
    consumerService = new EventLogConsumerService(
      config,
      new RabbitMQConsumer(connection, publisher),
      connection,
      eventLogs,
    );
    await consumerService.onApplicationBootstrap();
    // NEB-77: the publisher is outbox-first, so the PUBLISH log row is written
    // by the relay once RabbitMQ confirmed the publish.
    const outbox = new NotificationOutboxService(db);
    eventPublisher = new NotificationEventPublisher(outbox);
    const relayEnv: Record<string, string> = {
      OUTBOX_RELAY_INTERVAL_MS: '600000',
      OUTBOX_RELAY_BATCH_SIZE: '10',
      OUTBOX_RELAY_MAX_DRAIN_PASSES: '3',
    };
    relay = new OutboxRelayService(
      db,
      outbox,
      publisher,
      eventLogs,
      { get: (key: string) => relayEnv[key] } as unknown as ConfigService,
      new BrokerMetricsService(),
      new DefaultBrokerAvailabilityGate(true),
    );
  });

  afterAll(async () => {
    // Cleanup errors are collected and re-thrown: never swallowed.
    const cleanupErrors: string[] = [];
    const noteError = (label: string) => (error: unknown) => {
      cleanupErrors.push(
        `${label}: ${error instanceof Error ? error.message : String(error)}`,
      );
    };

    // 1) Close the consumer and its connection first.
    await consumerService
      ?.onApplicationShutdown()
      .catch(noteError('consumer shutdown'));
    await connection?.close().catch(noteError('service connection close'));

    // 2) Then remove this run's broker resources via the admin connection.
    if (adminChannel?.open) {
      const perRunQueues = [
        EVENT_LOG_QUEUE_RUN,
        dlqQueue(EVENT_LOG_QUEUE_RUN),
        ...DEFAULT_RETRY_PROFILE.delaysMs.map((ms) =>
          retryQueue(EVENT_LOG_QUEUE_RUN, ms),
        ),
      ];
      for (const queue of perRunQueues) {
        await adminChannel
          .deleteQueue(queue)
          .catch(noteError(`delete queue ${queue}`));
      }
      await adminChannel
        .deleteExchange(retryExchange(EVENT_LOG_QUEUE_RUN))
        .catch(noteError('delete retry exchange'));
      await adminChannel
        .deleteExchange(dlxExchange(EVENT_LOG_QUEUE_RUN))
        .catch(noteError('delete dlx exchange'));
    }
    await adminConnection?.close().catch(noteError('admin connection close'));

    // 3) Finally the database (only when setup actually created it: a failed
    // beforeAll must not produce secondary cleanup errors).
    await db?.destroy().catch(noteError('datasource destroy'));
    if (DB_URL && dbSetupDone) {
      await dropTestDatabase(DB_URL).catch(noteError('drop test database'));
    }

    if (cleanupErrors.length > 0) {
      throw new Error(
        `NEB-72 integration cleanup failed:\n- ${cleanupErrors.join('\n- ')}`,
      );
    }
  });

  it('automatically logs an event delivered to the catch-all queue, with sensitive payload fields masked at rest', async () => {
    const message = eventMessage('OrderCompleted', 'commerce-service', {
      orderId: 'ORD-72',
      note: 'not sensitive',
      recipientEmail: 'buyer@example.com',
      phoneNumber: '0901000111',
      shippingAddress: '12 Le Loi, District 1',
      accessToken: 'jwt-value',
    });
    await publish(message);

    await waitFor(
      async () => (await rowsFor(message.eventId as string)).length === 1,
    );
    const [row] = await rowsFor(message.eventId as string);
    expect(row.action).toBe('RECEIVE');
    expect(row.operator).toBe('notification-service');
    expect(row.event_type).toBe('OrderCompleted');
    expect(row.trace_id).toBe(message.traceId);
    // Message stores the full envelope; the source stays visible there.
    expect(row.message.producer).toBe('commerce-service');
    const payload = row.message.payload as Record<string, unknown>;
    expect(payload.orderId).toBe('ORD-72');
    expect(payload.note).toBe('not sensitive');
    expect(payload.recipientEmail).toBe('[REDACTED]');
    expect(payload.phoneNumber).toBe('[REDACTED]');
    expect(payload.shippingAddress).toBe('[REDACTED]');
    expect(payload.accessToken).toBe('[REDACTED]');
  });

  it('is idempotent by eventId: redelivery does not create a duplicate log', async () => {
    const message = eventMessage('OrderCompleted', 'commerce-service', {
      orderId: 'ORD-DUP',
    });
    await publish(message);
    await publish(message); // redelivery of the exact same envelope

    await waitFor(
      async () => (await rowsFor(message.eventId as string)).length === 1,
    );
    await waitFor(async () => (await queueDepth(EVENT_LOG_QUEUE_RUN)) === 0);
    const rows = await rowsFor(message.eventId as string);
    expect(rows).toHaveLength(1);
  });

  it('logs events of any domain through the catch-all binding', async () => {
    const message = eventMessage('AuctionEnded', 'auction-service', {
      auctionId: randomUUID(),
      productId: randomUUID(),
      sellerId: randomUUID(),
      endedAt: new Date().toISOString(),
      winnerId: null,
      finalPrice: null,
      currency: 'VND',
    });
    await publish(message, AUCTION_ENDED_RK);

    await waitFor(
      async () => (await rowsFor(message.eventId as string)).length === 1,
    );
    const [row] = await rowsFor(message.eventId as string);
    expect(row.event_type).toBe('AuctionEnded');
    expect(row.message.producer).toBe('auction-service');
  });

  it('dead-letters a permanent persistence failure instead of acking the log away', async () => {
    const message = eventMessage(
      'OrderCompleted',
      'commerce-service',
      { orderId: 'ORD-TOO-LONG-TRACE' },
      { traceId: `trace-${'x'.repeat(300)}` }, // exceeds varchar(200): pg 22001
    );
    await publish(message);

    await waitFor(
      async () => (await queueDepth(dlqQueue(EVENT_LOG_QUEUE_RUN))) === 1,
    );
    const dead = await adminChannel.get(dlqQueue(EVENT_LOG_QUEUE_RUN), {
      noAck: true,
    });
    expect(dead).toBeTruthy();
    const headers = (dead!.properties.headers ?? {}) as Record<string, unknown>;
    expect(headers['x-dead-letter-reason']).toBe('HANDLER_REJECTED');
    const body = JSON.parse(dead!.content.toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(body.eventId).toBe(message.eventId);
    // The failed log never landed in the table.
    const rows = await rowsFor(message.eventId as string);
    expect(rows).toHaveLength(0);
  });

  it('retries a transient persistence failure through the event-log retry queue and eventually logs', async () => {
    const message = eventMessage('OrderCompleted', 'commerce-service', {
      orderId: 'ORD-FLAKY',
    });
    eventLogs.failOnce.add(message.eventId as string);
    await publish(message);

    // First delivery fails -> republished to retryQueue(1s) -> redelivered
    // -> succeeds. The DLQ must stay empty for this event.
    await waitFor(
      async () => (await rowsFor(message.eventId as string)).length === 1,
      20000,
    );
    const [row] = await rowsFor(message.eventId as string);
    expect(row.action).toBe('RECEIVE');
    expect(await queueDepth(dlqQueue(EVENT_LOG_QUEUE_RUN))).toBe(0);
  });

  it('outbox-first publisher: the PUBLISH log appears only after the relay confirmed the publish, then the catch-all adds RECEIVE', async () => {
    const message = eventMessage('NotificationSent', 'notification-service', {
      notificationId: 'N-72',
    });
    const envelope = message as unknown as Parameters<
      NotificationEventPublisher['publish']
    >[0];

    // NEB-77: publish() only enqueues. Nothing reached the broker yet, so no
    // PUBLISH row may exist — the log must never claim a delivery that did not
    // happen.
    await expect(eventPublisher.publish(envelope)).resolves.toEqual({
      enqueued: true,
    });
    expect(await rowsFor(message.eventId as string, 'PUBLISH')).toHaveLength(0);
    const [pending] = (await db.query(
      `SELECT status, domain FROM notification_outbox WHERE event_id = $1`,
      [message.eventId],
    )) as Array<{ status: string; domain: string }>;
    expect(pending.status).toBe('PENDING');
    expect(pending.domain).toBe('notification');

    // The relay publishes and writes the PUBLISH row in ONE transaction.
    const drained = await relay.drain('test');
    expect(drained.published).toBeGreaterThanOrEqual(1);
    const publishRows = await rowsFor(message.eventId as string, 'PUBLISH');
    expect(publishRows).toHaveLength(1);
    expect(publishRows[0].operator).toBe('notification-service');
    const [published] = (await db.query(
      `SELECT status, attempts, published_at FROM notification_outbox WHERE event_id = $1`,
      [message.eventId],
    )) as Array<{ status: string; attempts: number; published_at: Date }>;
    expect(published.status).toBe('PUBLISHED');
    expect(published.attempts).toBe(1);
    expect(published.published_at).toBeInstanceOf(Date);

    // The same event loops back through the catch-all queue as RECEIVE.
    await waitFor(
      async () => (await rowsFor(message.eventId as string)).length === 2,
    );
    const all = await rowsFor(message.eventId as string);
    expect(all.map((r) => r.action).sort()).toEqual(['PUBLISH', 'RECEIVE']);

    // Enqueueing the same event again is a no-op (restart safety).
    await expect(eventPublisher.publish(envelope)).resolves.toEqual({
      enqueued: false,
    });
  });

  it('list API against the real DB: newest first by default, filters, pagination and "No Data"', async () => {
    const result = await eventLogs.list({});
    expect(result.empty).toBe(false);
    expect(result.message).toBeUndefined();
    expect(result.items.length).toBeGreaterThan(0);
    // Default sort: created_at DESC (newest first).
    const timestamps = result.items.map((item) => item.createdAt);
    const sorted = [...timestamps].sort((a, b) => b.localeCompare(a));
    expect(timestamps).toEqual(sorted);
    // Identity list convention: 10 items per page by default.
    expect(result.pagination).toMatchObject({ page: 1, limit: 10 });
    expect(result.pagination.total).toBe(result.items.length);

    const filtered = await eventLogs.list({ eventType: 'OrderCompleted' });
    expect(filtered.empty).toBe(false);
    for (const item of filtered.items) {
      expect(item.eventType).toBe('OrderCompleted');
    }

    const paged = await eventLogs.list({ page: 1, limit: 1 });
    expect(paged.items).toHaveLength(1);
    expect(paged.pagination.totalPages).toBe(paged.pagination.total);

    const searched = await eventLogs.list({ search: 'AuctionEnded' });
    expect(searched.items.every((i) => i.eventType === 'AuctionEnded')).toBe(
      true,
    );

    const emptyResult = await eventLogs.list({
      eventType: 'EventThatNeverHappened',
    });
    expect(emptyResult).toMatchObject({
      items: [],
      empty: true,
      message: 'No Data',
    });
  });

  it('detail API against the real DB returns the stored masked content, and 404s for unknown ids', async () => {
    const list = await eventLogs.list({
      eventType: 'OrderCompleted',
      limit: 100,
    });
    const target = list.items[0];
    const detail = await eventLogs.detail(target.id);
    expect(detail).toMatchObject({
      id: target.id,
      eventId: target.eventId,
      action: 'RECEIVE',
      operator: 'notification-service',
    });
    expect(detail.message).toEqual(target.message);

    await expect(eventLogs.detail(randomUUID())).rejects.toMatchObject({
      status: 404,
    });
  });
});
