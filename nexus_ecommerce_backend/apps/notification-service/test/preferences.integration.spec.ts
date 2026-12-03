/**
 * NEB-74 integration tests: real PostgreSQL (dedicated nexus_test_notification
 * database) and real RabbitMQ (unique per-run queue names). Verifies what
 * mock-only tests cannot:
 * - the UNIQUE (user_id, notification_type, channel) constraint together with
 *   ON CONFLICT DO NOTHING seeding (idempotent, never overwrites user choices);
 * - UserRegistered flowing through the real consumer + registry + claim
 *   transaction into the preferences table;
 * - redelivery (same eventId) and producer-side retry (NEW eventId) both keep
 *   a disabled preference disabled;
 * - atomic rejection when disabling a mandatory type: nothing is written.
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
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
} from '../src/preferences/preference.constants.js';
import { PreferencesService } from '../src/preferences/preferences.service.js';
import { UserRegisteredHandler } from '../src/preferences/user-registered.handler.js';
import { UserContactsService } from '../src/contacts/user-contacts.service.js';
import type { DataSource } from 'typeorm';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const RUN_ID = `${Date.now()}-${process.pid}`;
const QUEUE = `notification-test-${RUN_ID}.preferences`;
const USER_REGISTERED_RK = buildRoutingKey('user', 'UserRegistered');
const EXPECTED_ROWS = NOTIFICATION_TYPES.length * NOTIFICATION_CHANNELS.length;

/**
 * Hard safety gate: only a LOCAL PostgreSQL and only the dedicated
 * nexus_test_notification database may ever be created, migrated, written to
 * or dropped by this suite. Runs before any connection is opened.
 */
function assertSafeTestTarget(url: string): void {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !LOCAL_HOSTS.has(parsed.hostname) ||
    dbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `NEB-74 integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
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
// Gate immediately after resolution, before any ping, connection or DDL.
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

function userRegisteredMessage(userId: string): Record<string, unknown> {
  return {
    eventId: randomUUID(),
    eventType: 'UserRegistered',
    eventVersion: 1,
    producer: 'identity-service',
    timestamp: new Date().toISOString(),
    traceId: `trace-${randomUUID()}`,
    payload: {
      userId,
      email: 'new.user@example.com',
      fullName: 'New User',
      registeredAt: new Date().toISOString(),
      initialTrustLevel: 'STANDARD',
    },
  };
}

describe('NEB-74 notification preferences (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let connection: RabbitMQConnection;
  let publisher: RabbitMQPublisher;
  let adminChannel: amqplib.Channel;
  let service: NotificationConsumerService;
  let preferences: PreferencesService;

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

  async function publish(message: Record<string, unknown>): Promise<void> {
    await publisher.publish(
      EXCHANGE_EVENTS,
      USER_REGISTERED_RK,
      Buffer.from(JSON.stringify(message)),
    );
  }

  async function queueDepth(queue: string): Promise<number> {
    const status = await adminChannel.checkQueue(queue);
    return status.messageCount;
  }

  async function preferenceRows(
    userId: string,
  ): Promise<
    Array<{ notification_type: string; channel: string; enabled: boolean }>
  > {
    return (await db.query(
      `SELECT notification_type, channel, enabled
       FROM notification_preferences WHERE user_id = $1
       ORDER BY notification_type, channel`,
      [userId],
    )) as unknown as Array<{
      notification_type: string;
      channel: string;
      enabled: boolean;
    }>;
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
        `NEB-74 integration cannot run: PostgreSQL reachable=${pgAvailable} (url configured=${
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
        routingKeys: [USER_REGISTERED_RK],
        retryProfile: DEFAULT_RETRY_PROFILE,
      },
    ]);

    // Real service graph: PreferencesService + UserRegisteredHandler on the
    // real DataSource, dispatched by the real consumer service.
    preferences = new PreferencesService(db, config);
    const contacts = new UserContactsService(db);
    const handler = new UserRegisteredHandler(preferences, contacts);
    service = new NotificationConsumerService(
      config,
      new RabbitMQConsumer(connection, publisher),
      connection,
      new NotificationHandlerRegistry([handler]),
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

  it('UserRegistered through the real broker seeds the full default matrix', async () => {
    const userId = randomUUID();
    const message = userRegisteredMessage(userId);
    await publish(message);

    await waitFor(
      async () => (await preferenceRows(userId)).length === EXPECTED_ROWS,
    );
    await waitFor(
      async () => (await countProcessed(message.eventId as string)) === 1,
    );
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);

    const rows = await preferenceRows(userId);
    expect(rows).toHaveLength(EXPECTED_ROWS);
    expect(rows.every((r) => r.enabled === true)).toBe(true);
    const keys = rows.map((r) => `${r.notification_type}:${r.channel}`);
    expect(new Set(keys).size).toBe(EXPECTED_ROWS);
  });

  it('redelivery of the same eventId is deduped by processed_messages', async () => {
    const userId = randomUUID();
    const message = userRegisteredMessage(userId);
    await publish(message);
    await waitFor(
      async () => (await preferenceRows(userId)).length === EXPECTED_ROWS,
    );

    await publish(message);
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(await countProcessed(message.eventId as string)).toBe(1);
    expect(await preferenceRows(userId)).toHaveLength(EXPECTED_ROWS);
  });

  it('retry with a NEW eventId never re-enables a preference the user disabled', async () => {
    const userId = randomUUID();
    const first = userRegisteredMessage(userId);
    await publish(first);
    await waitFor(
      async () => (await preferenceRows(userId)).length === EXPECTED_ROWS,
    );

    // The user disables an optional type/channel via the real service.
    const updated = await preferences.updatePreferences(userId, [
      { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
    ]);
    expect(
      updated.preferences.find(
        (p) => p.type === 'AUCTION_ACTIVITY' && p.channel === 'PUSH',
      ),
    ).toMatchObject({ enabled: false });

    // Producer-side retry: a different eventId for the same registration, so
    // processed_messages does NOT dedupe it; ON CONFLICT DO NOTHING must.
    const retry = userRegisteredMessage(userId);
    await publish(retry);
    await waitFor(
      async () => (await countProcessed(retry.eventId as string)) === 1,
    );
    await waitFor(async () => (await queueDepth(QUEUE)) === 0);

    const rows = await preferenceRows(userId);
    expect(rows).toHaveLength(EXPECTED_ROWS);
    expect(
      rows.find(
        (r) =>
          r.notification_type === 'AUCTION_ACTIVITY' && r.channel === 'PUSH',
      ),
    ).toMatchObject({ enabled: false });
  });

  it('ensureDefaults is idempotent on the real UNIQUE constraint', async () => {
    const userId = randomUUID();
    const first = await preferences.ensureDefaults(userId);
    expect(first.inserted).toBe(EXPECTED_ROWS);
    const second = await preferences.ensureDefaults(userId);
    expect(second.inserted).toBe(0);
    expect(await preferenceRows(userId)).toHaveLength(EXPECTED_ROWS);
  });

  it('rejects disabling a mandatory type atomically: the real DB keeps every row', async () => {
    const userId = randomUUID();
    await preferences.ensureDefaults(userId);
    await preferences.updatePreferences(userId, [
      { type: 'SHIPPING', channel: 'EMAIL', enabled: false },
    ]);

    await expect(
      preferences.updatePreferences(userId, [
        { type: 'ACCOUNT', channel: 'PUSH', enabled: false },
        { type: 'PAYMENT', channel: 'EMAIL', enabled: false },
      ]),
    ).rejects.toMatchObject({ status: 400 });

    const rows = await preferenceRows(userId);
    expect(rows).toHaveLength(EXPECTED_ROWS);
    // The earlier SHIPPING change stays; the rejected batch wrote nothing and
    // ACCOUNT/PUSH is still enabled.
    expect(
      rows.find(
        (r) => r.notification_type === 'SHIPPING' && r.channel === 'EMAIL',
      ),
    ).toMatchObject({ enabled: false });
    expect(
      rows.find(
        (r) => r.notification_type === 'ACCOUNT' && r.channel === 'PUSH',
      ),
    ).toMatchObject({ enabled: true });
  });

  it('canSend reflects real rows, mandatory policy and the global channel switch', async () => {
    const userId = randomUUID();
    await preferences.ensureDefaults(userId);
    await preferences.updatePreferences(userId, [
      { type: 'SHIPPING', channel: 'PUSH', enabled: false },
    ]);

    // Mandatory ignores stored preferences.
    await expect(
      preferences.canSend({ userId, type: 'ORDER', channel: 'EMAIL' }),
    ).resolves.toBe(true);
    // Disabled optional row.
    await expect(
      preferences.canSend({ userId, type: 'SHIPPING', channel: 'PUSH' }),
    ).resolves.toBe(false);
    // Enabled optional row.
    await expect(
      preferences.canSend({ userId, type: 'SHIPPING', channel: 'EMAIL' }),
    ).resolves.toBe(true);
    // Unknown user, no rows: default enabled.
    await expect(
      preferences.canSend({
        userId: randomUUID(),
        type: 'ACCOUNT',
        channel: 'PUSH',
      }),
    ).resolves.toBe(true);

    // Operational kill switch beats even a mandatory type.
    envMap.EMAIL_NOTIFICATION_ENABLED = 'false';
    await expect(
      preferences.canSend({ userId, type: 'ORDER', channel: 'EMAIL' }),
    ).resolves.toBe(false);
    await expect(
      preferences.canSend({ userId, type: 'ORDER', channel: 'PUSH' }),
    ).resolves.toBe(true);
    envMap.EMAIL_NOTIFICATION_ENABLED = 'true';
  });

  it('getPreferences lazily seeds a user whose event was never consumed', async () => {
    // Simulates production while NOTIFICATION_CONSUMER_ENABLED=false: no
    // UserRegistered handler ran, the first GET must materialize defaults.
    const userId = randomUUID();
    const view = await preferences.getPreferences(userId);
    expect(view.preferences).toHaveLength(EXPECTED_ROWS);
    expect(await preferenceRows(userId)).toHaveLength(EXPECTED_ROWS);
  });
});
