/**
 * NEB-71 integration tests: real PostgreSQL (dedicated nexus_test_notification
 * database) and real RabbitMQ (unique per-run queue names). Verifies what
 * mock-only tests cannot: migration DDL and CHECK/UNIQUE constraints, envelope
 * parse/version validation on the consume path, DLQ and retry routing,
 * transactional idempotency, and cleanup afterwards.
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
import { NotificationPermanentError } from '../src/consumer/error-classifier.js';
import type {
  NotificationEventContext,
  NotificationEventHandler,
} from '../src/consumer/event-handler.interface.js';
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
  revertLastMigrationCommand,
  runMigrationsCommand,
} from '../src/database/runner.js';
import type { DataSource } from 'typeorm';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const RUN_ID = `${Date.now()}-${process.pid}`;
const QUEUE = `notification-test-${RUN_ID}.events`;
const ORDER_PAID_RK = buildRoutingKey('commerce', 'OrderPaid');
const ORDER_CANCELLED_RK = buildRoutingKey('commerce', 'OrderCancelled');
const GHOST_RK = buildRoutingKey('commerce', 'GhostEvent');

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

/** Resolve the dedicated test DB URL; undefined when unconfigured. */
function testDatabaseUrl(): string | undefined {
  try {
    return resolveNotificationTestDatabaseUrl(process.env);
  } catch {
    return undefined;
  }
}

const DB_URL = testDatabaseUrl();
// Hard safety gate right after resolution, before any connection or DDL:
// only a LOCAL host and only nexus_test_notification may be used. No
// credentials or full URLs are included in the message.
if (DB_URL !== undefined) {
  const parsedTarget = new URL(DB_URL);
  const targetDbName = decodeURIComponent(
    parsedTarget.pathname.replace(/^\/+/, ''),
  );
  if (
    !LOCAL_HOSTS.has(parsedTarget.hostname) ||
    targetDbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `NEB-71 integration refused: target host "${parsedTarget.hostname}" database "${targetDbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
    );
  }
}
const RABBIT_URL =
  process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';

const pgAvailable = DB_URL !== undefined && (await pingPostgres(DB_URL));
const rabbitAvailable = await pingRabbit(RABBIT_URL);
const available = pgAvailable && rabbitAvailable;

/** Asserts the URL is the local dedicated test database before dropping it. */
function assertSafeToDropTestDatabase(url: string): void {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !LOCAL_HOSTS.has(parsed.hostname) ||
    dbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `Refusing to drop database "${dbName}" on host "${parsed.hostname}": only local ${NOTIFICATION_TEST_DB_NAME} may be dropped by tests.`,
    );
  }
}

async function dropTestDatabase(url: string): Promise<void> {
  assertSafeToDropTestDatabase(url);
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

function orderPaidMessage(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    eventId: randomUUID(),
    eventType: 'OrderPaid',
    eventVersion: 1,
    producer: 'commerce-service',
    timestamp: now,
    traceId: `trace-${randomUUID()}`,
    payload: {
      orderId: 'ORD-1',
      buyerId: randomUUID(),
      amount: '1500000',
      currency: 'VND',
      paymentMethod: 'STRIPE',
      transactionRef: 'tx-1',
      paidAt: now,
    },
    ...overrides,
  };
}

describe('NEB-71 notification DB + consumer (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let adminChannel: amqplib.Channel;
  let service: NotificationConsumerService;

  const handled: NotificationEventContext[] = [];
  let handlerMode: 'ok' | 'permanent' | 'transient-once' = 'ok';

  const orderPaidHandler: NotificationEventHandler = {
    eventType: 'OrderPaid',
    handle: async (context) => {
      if (handlerMode === 'permanent') {
        throw new NotificationPermanentError('integration permanent failure');
      }
      if (handlerMode === 'transient-once') {
        handlerMode = 'ok';
        throw new Error('integration transient failure');
      }
      // Real side effect inside the claim transaction: proves the handler
      // shares it with the processed_messages insert.
      await context.manager.query(
        `INSERT INTO notifications (user_id, type, channel, status, content, source_event_id, trace_id)
         VALUES (NULL, 'ORDER_PAID', 'EMAIL', 'PENDING', $1, $2, $3)`,
        [
          'Order paid integration fixture',
          context.envelope.eventId,
          context.envelope.traceId,
        ],
      );
      handled.push(context);
    },
  };

  async function publish(
    message: Record<string, unknown>,
    routingKey = ORDER_PAID_RK,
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

  /** Drains one message from a queue and returns its parsed body + headers. */
  async function takeMessage(queue: string): Promise<{
    body: Record<string, unknown>;
    headers: Record<string, unknown>;
  }> {
    const got = await adminChannel.get(queue, { noAck: true });
    expect(got, `expected a message on ${queue}`).toBeTruthy();
    return {
      body: JSON.parse(got!.content.toString('utf8')) as Record<
        string,
        unknown
      >,
      headers: (got!.properties.headers ?? {}) as Record<string, unknown>,
    };
  }

  async function countProcessed(eventId: string): Promise<number> {
    const rows = (await db.query(
      `SELECT COUNT(*)::int AS count FROM processed_messages WHERE message_id = $1 AND consumer_name = $2`,
      [eventId, QUEUE],
    )) as unknown as Array<{ count: number }>;
    return rows[0].count;
  }

  beforeAll(async () => {
    // Fail loudly instead of skipping: a green run must mean a real run.
    if (!available) {
      throw new Error(
        `NEB-71 integration cannot run: PostgreSQL reachable=${pgAvailable} (url configured=${
          DB_URL !== undefined
        }), RabbitMQ reachable=${rabbitAvailable}. Configure NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) in the repo-root .env and start both services (docker compose up -d), then re-run. Credentials and URLs are never logged.`,
      );
    }
    // Dedicated test database: created and migrated from scratch.
    await ensureDatabaseExists(DB_URL!);
    dbSetupDone = true;
    await runMigrationsCommand(DB_URL!);
    db = createNotificationDataSource(DB_URL!);
    await db.initialize();

    // Per-run broker topology (unique queue names; shared exchange is asserted
    // idempotently and never deleted).
    connection = new RabbitMQConnection(RABBIT_URL);
    publisher = new RabbitMQPublisher(connection);
    adminChannel = await connection.createChannel();
    await declareTopology(adminChannel, [
      {
        service: 'notification-service-test',
        queue: QUEUE,
        routingKeys: [ORDER_PAID_RK, ORDER_CANCELLED_RK, GHOST_RK],
        retryProfile: DEFAULT_RETRY_PROFILE,
      },
    ]);

    const envMap: Record<string, string> = {
      NOTIFICATION_CONSUMER_ENABLED: 'true',
      NOTIFICATION_QUEUE: QUEUE,
    };
    const config = {
      get: (key: string) => envMap[key],
    } as unknown as ConfigService;
    service = new NotificationConsumerService(
      config,
      new RabbitMQConsumer(connection, publisher),
      connection,
      new NotificationHandlerRegistry([orderPaidHandler]),
      new ProcessedMessagesRepository(db),
    );
    await service.onApplicationBootstrap();
  });

  afterAll(async () => {
    // Remove this run's broker resources first: shutting the service down also
    // closes the shared connection (and with it adminChannel).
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

  it('handles a valid message: dispatch, transactional side effects, idempotency row', async () => {
    const message = orderPaidMessage();
    await publish(message);

    await waitFor(() => handled.length === 1);
    const context = handled[0];
    expect(context.envelope.eventId).toBe(message.eventId);
    expect(context.envelope.traceId).toBe(message.traceId);
    expect(context.envelope.eventType).toBe('OrderPaid');

    await waitFor(
      async () => (await countProcessed(message.eventId as string)) === 1,
    );
    const notifications = (await db.query(
      `SELECT channel, status, trace_id FROM notifications WHERE source_event_id = $1`,
      [message.eventId],
    )) as unknown as Array<{
      channel: string;
      status: string;
      trace_id: string;
    }>;
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toEqual({
      channel: 'EMAIL',
      status: 'PENDING',
      trace_id: message.traceId,
    });
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
  });

  it('processes a duplicate delivery exactly once (idempotent by eventId)', async () => {
    const message = orderPaidMessage();
    await publish(message);
    await waitFor(() => handled.length === 2);

    // Redeliver the identical envelope (at-least-once broker semantics).
    await publish(message);
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
    // Give a redelivered message time to be (wrongly) handled again.
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(
      handled.filter((c) => c.envelope.eventId === message.eventId),
    ).toHaveLength(1);
    expect(await countProcessed(message.eventId as string)).toBe(1);
    const rows = (await db.query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE source_event_id = $1`,
      [message.eventId],
    )) as unknown as Array<{ count: number }>;
    expect(rows[0].count).toBe(1);
  });

  it('dead-letters a message whose payload fails the schema (never reaches the handler)', async () => {
    const before = handled.length;
    const message = orderPaidMessage();
    (message.payload as Record<string, unknown>).amount = 'not-a-decimal';
    await publish(message);

    await waitFor(async () => (await queueDepth(dlqQueue(QUEUE))) >= 1);
    const dlqMessage = await takeMessage(dlqQueue(QUEUE));
    expect(dlqMessage.body.eventId).toBe(message.eventId);
    expect(dlqMessage.headers['x-dead-letter-reason']).toBe('PARSE_FAILED');
    expect(handled).toHaveLength(before);
    expect(await countProcessed(message.eventId as string)).toBe(0);
  });

  it('dead-letters an unknown event version', async () => {
    const message = orderPaidMessage({ eventVersion: 99 });
    await publish(message);

    await waitFor(async () => (await queueDepth(dlqQueue(QUEUE))) >= 1);
    const dlqMessage = await takeMessage(dlqQueue(QUEUE));
    expect(dlqMessage.body.eventId).toBe(message.eventId);
    expect(dlqMessage.body.eventVersion).toBe(99);
    expect(dlqMessage.headers['x-dead-letter-reason']).toBe('PARSE_FAILED');
    expect(await countProcessed(message.eventId as string)).toBe(0);
  });

  it('dead-letters an eventType unknown to the Event Registry', async () => {
    const message = orderPaidMessage({ eventType: 'GhostEvent' });
    await publish(message, GHOST_RK);

    await waitFor(async () => (await queueDepth(dlqQueue(QUEUE))) >= 1);
    const dlqMessage = await takeMessage(dlqQueue(QUEUE));
    expect(dlqMessage.body.eventType).toBe('GhostEvent');
    expect(dlqMessage.headers['x-dead-letter-reason']).toBe('PARSE_FAILED');
  });

  it('dead-letters a valid event that has no registered handler (preserved for replay, not dropped)', async () => {
    // OrderCancelled parses fine (stub schema) but no handler is registered.
    const message = {
      eventId: randomUUID(),
      eventType: 'OrderCancelled',
      eventVersion: 1,
      producer: 'commerce-service',
      timestamp: new Date().toISOString(),
      traceId: `trace-${randomUUID()}`,
      payload: { orderId: 'ORD-42' },
    };
    await publish(message, ORDER_CANCELLED_RK);

    await waitFor(async () => (await queueDepth(dlqQueue(QUEUE))) >= 1);
    const dlqMessage = await takeMessage(dlqQueue(QUEUE));
    expect(dlqMessage.body.eventId).toBe(message.eventId);
    expect(dlqMessage.headers['x-dead-letter-reason']).toBe('HANDLER_REJECTED');
    expect(await countProcessed(message.eventId)).toBe(0);
  });

  it('routes a permanent handler failure to the DLQ and rolls back the claim transaction', async () => {
    handlerMode = 'permanent';
    const message = orderPaidMessage();
    await publish(message);

    await waitFor(async () => (await queueDepth(dlqQueue(QUEUE))) >= 1);
    const dlqMessage = await takeMessage(dlqQueue(QUEUE));
    expect(dlqMessage.body.eventId).toBe(message.eventId);
    expect(dlqMessage.headers['x-dead-letter-reason']).toBe('HANDLER_REJECTED');
    // Rolled back with the transaction: no idempotency row, no notification.
    expect(await countProcessed(message.eventId as string)).toBe(0);
    handlerMode = 'ok';
  });

  it('retries a transient handler failure via the delay queue, then succeeds', async () => {
    handlerMode = 'transient-once';
    const message = orderPaidMessage();
    await publish(message);

    // First attempt fails -> republished to the 1s delay queue.
    await waitFor(async () => (await queueDepth(retryQueue(QUEUE, 1000))) >= 1);
    // After the TTL the message is redelivered and now handled successfully.
    await waitFor(() =>
      handled.some((c) => c.envelope.eventId === message.eventId),
    );
    await waitFor(
      async () => (await countProcessed(message.eventId as string)) === 1,
    );
  });

  it('enforces the v1 channel CHECK (EMAIL, PUSH only) and processed_messages uniqueness', async () => {
    await expect(
      db.query(
        `INSERT INTO notifications (user_id, type, channel, status, content)
         VALUES (NULL, 'TEST', 'SMS', 'PENDING', 'sms is not a v1 channel')`,
      ),
    ).rejects.toThrow(/notifications_channel_check/);

    for (const channel of ['EMAIL', 'PUSH']) {
      await db.query(
        `INSERT INTO notifications (user_id, type, channel, status, content)
         VALUES (NULL, 'TEST', $1, 'PENDING', 'allowed v1 channel')`,
        [channel],
      );
    }

    const messageId = randomUUID();
    await db.query(
      `INSERT INTO processed_messages (message_id, consumer_name, event_type) VALUES ($1, $2, 'OrderPaid')`,
      [messageId, 'constraint-check'],
    );
    await expect(
      db.query(
        `INSERT INTO processed_messages (message_id, consumer_name, event_type) VALUES ($1, $2, 'OrderPaid')`,
        [messageId, 'constraint-check'],
      ),
    ).rejects.toThrow(/uq_processed_messages_message_consumer/);
  });

  it('reverting the latest migrations removes NEB-77, NEB-73 and NEB-75 additions in order, then recreates them', async () => {
    // Migrations are registered in timestamp order: NEB-71, NEB-72, NEB-76,
    // NEB-75, NEB-73, then NEB-77. Reverting peels off only the latest
    // migration each time, preserving all earlier service tables.
    const tablesSql = `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN
         ('notifications', 'notification_preferences', 'delivery_attempts', 'processed_messages', 'event_logs', 'device_tokens', 'delivery_attempt_devices', 'user_contacts', 'email_templates', 'email_deliveries', 'email_delivery_events', 'notification_outbox', 'broker_health_state')
       ORDER BY table_name`;
    const titleColumnSql = `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'title'`;
    const dedupConstraintSql = `SELECT conname FROM pg_constraint
       WHERE conname = 'uq_notifications_event_user_channel'`;

    const allTables = [
      'delivery_attempt_devices',
      'delivery_attempts',
      'device_tokens',
      'email_deliveries',
      'email_delivery_events',
      'email_templates',
      'event_logs',
      'notification_preferences',
      'notification_outbox',
      'notifications',
      'processed_messages',
      'user_contacts',
      'broker_health_state',
    ];
    allTables.sort();

    // Sanity: the NEB-73 additions exist before reverting.
    expect(await db.query(titleColumnSql)).toEqual([{ column_name: 'title' }]);
    expect(await db.query(dedupConstraintSql)).toEqual([
      { conname: 'uq_notifications_event_user_channel' },
    ]);

    await revertLastMigrationCommand(DB_URL!);
    const afterNeb77Down = (await db.query(tablesSql)) as unknown as Array<{
      table_name: string;
    }>;
    expect(afterNeb77Down.map((row) => row.table_name)).toEqual(
      allTables.filter(
        (table) =>
          table !== 'notification_outbox' && table !== 'broker_health_state',
      ),
    );
    expect(await db.query(titleColumnSql)).toEqual([{ column_name: 'title' }]);
    expect(await db.query(dedupConstraintSql)).toEqual([
      { conname: 'uq_notifications_event_user_channel' },
    ]);

    await revertLastMigrationCommand(DB_URL!);
    expect(await db.query(titleColumnSql)).toEqual([]);
    expect(await db.query(dedupConstraintSql)).toEqual([]);
    const afterNeb73Down = (await db.query(tablesSql)) as unknown as Array<{
      table_name: string;
    }>;
    expect(afterNeb73Down.map((row) => row.table_name)).toEqual(
      allTables.filter(
        (table) =>
          table !== 'notification_outbox' && table !== 'broker_health_state',
      ),
    );

    await revertLastMigrationCommand(DB_URL!);
    const afterDown = (await db.query(tablesSql)) as unknown as Array<{
      table_name: string;
    }>;
    expect(afterDown.map((row) => row.table_name)).toEqual([
      'delivery_attempt_devices',
      'delivery_attempts',
      'device_tokens',
      'event_logs',
      'notification_preferences',
      'notifications',
      'processed_messages',
    ]);

    await runMigrationsCommand(DB_URL!);
    const afterUp = (await db.query(tablesSql)) as unknown as Array<{
      table_name: string;
    }>;
    expect(afterUp.map((row) => row.table_name)).toEqual(allTables);
    expect(await db.query(titleColumnSql)).toEqual([{ column_name: 'title' }]);
  });
});
