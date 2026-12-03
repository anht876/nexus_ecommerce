/**
 * NEB-76 integration tests: real PostgreSQL (dedicated nexus_test_notification
 * database). FCM is faked at the FcmClient boundary (no real Firebase project
 * in tests); everything else — schema constraints, encryption at rest,
 * ownership transfer, attempt claiming, per-device results, retry target
 * selection, token auto-removal and masking — runs against the real database.
 *
 * Verifies what mock-only tests cannot:
 * - device_tokens: UNIQUE token_sha256 (global ownership), platform CHECK,
 *   AES-256-GCM ciphertext at rest (raw token never stored);
 * - delivery_attempt_devices: status CHECK, FK cascade with notifications;
 * - delivery_attempts: UNIQUE (notification_id, attempt_no) — the constraint
 *   the two-phase claim protects;
 * - dispatch concurrency: a second dispatch while an attempt is PENDING is
 *   skipped (no parallel attempt, no duplicate send);
 * - retry deduplication: only devices whose latest result failed transiently
 *   are re-sent to; devices that already received it never are;
 * - confirmed-dead tokens (UNREGISTERED) are auto-deleted; SENDER_ID_MISMATCH
 *   keeps tokens;
 * - statuses: SENT (provider acceptance) + sent_at, PENDING for transient
 *   remainders, FAILED terminal-permanent; EMAIL without adapter is a
 *   permanent per-notification failure;
 * - error_detail never contains raw tokens or raw provider messages.
 *
 * Required configuration (no credentials are invented):
 *   NOTIFICATION_DATABASE_URL or COMMERCE_DATABASE_URL -> postgres URL used
 *   to derive postgresql://.../nexus_test_notification
 *
 * Safety: the test database is only created/dropped when its URL points at a
 * LOCAL host AND the database name is exactly nexus_test_notification.
 */
import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Load the repo-root .env BEFORE any config resolution below (explicit path:
// the suite may run from any cwd). Does not override existing variables.
loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

import { randomUUID } from 'node:crypto';
import pg from 'pg';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChannelAdapterRegistry } from '../src/channels/channel-registry.js';
import { NotificationDispatchService } from '../src/channels/dispatch.service.js';
import { ChannelRoutingService } from '../src/channels/routing.service.js';
import type {
  FcmClient,
  FcmMessage,
  FcmTokenResult,
} from '../src/channels/push/fcm-client.js';
import { PushChannelAdapter } from '../src/channels/push/push-adapter.js';
import {
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationTestDatabaseUrl,
} from '../src/database/database-url.js';
import { createNotificationDataSource } from '../src/database/data-source.js';
import {
  ensureDatabaseExists,
  runMigrationsCommand,
} from '../src/database/runner.js';
import { DeviceTokensService } from '../src/device-tokens/device-tokens.service.js';
import { sha256Token } from '../src/device-tokens/token-encryption.js';
import { PreferencesService } from '../src/preferences/preferences.service.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const TEST_KEY_HEX =
  '9e8d7c6b5a49382716f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f30';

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
      `NEB-76 integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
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
  timeoutMs = 10000,
  intervalMs = 25,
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

/** FCM stand-in: per-token canned results, optional gate and error throw. */
class FakeFcmClient implements FcmClient {
  readonly calls: Array<{ tokens: string[]; message: FcmMessage }> = [];
  resultsByToken = new Map<string, FcmTokenResult>();
  defaultResult: FcmTokenResult = { success: true };
  throwError: Error | null = null;
  gate: Promise<void> | null = null;

  async sendMulticast(
    tokens: readonly string[],
    message: FcmMessage,
  ): Promise<FcmTokenResult[]> {
    this.calls.push({ tokens: [...tokens], message });
    if (this.gate) await this.gate;
    if (this.throwError) throw this.throwError;
    return tokens.map(
      (token) => this.resultsByToken.get(token) ?? this.defaultResult,
    );
  }

  reset(): void {
    this.calls.length = 0;
    this.resultsByToken.clear();
    this.defaultResult = { success: true };
    this.throwError = null;
    this.gate = null;
  }
}

const envMap: Record<string, string> = {
  DEVICE_TOKEN_ENCRYPTION_KEY: TEST_KEY_HEX,
  FCM_PROJECT_ID: 'nexus-test-project',
  FCM_CLIENT_EMAIL: 'test@nexus-test-project.iam.gserviceaccount.com',
  FCM_PRIVATE_KEY:
    '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
  EMAIL_NOTIFICATION_ENABLED: 'true',
  PUSH_NOTIFICATION_ENABLED: 'true',
  TRANSACTIONAL_NOTIFICATION_MANDATORY: 'true',
};
const config = {
  get: (key: string) => envMap[key],
} as unknown as ConfigService;

describe('NEB-76 push delivery and device tokens (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let deviceTokens: DeviceTokensService;
  let fcm: FakeFcmClient;
  let registry: ChannelAdapterRegistry;
  let dispatch: NotificationDispatchService;
  let routing: ChannelRoutingService;
  let preferences: PreferencesService;

  beforeAll(async () => {
    // Fail loudly instead of skipping: a green run must mean a real run.
    if (!pgAvailable) {
      throw new Error(
        `NEB-76 integration cannot run: PostgreSQL reachable=${pgAvailable} (url configured=${
          DB_URL !== undefined
        }). Configure NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) in the repo-root .env and start PostgreSQL, then re-run.`,
      );
    }
    await ensureDatabaseExists(DB_URL!);
    dbSetupDone = true;
    await runMigrationsCommand(DB_URL!);
    db = createNotificationDataSource(DB_URL!);
    await db.initialize();

    deviceTokens = new DeviceTokensService(db, config);
    fcm = new FakeFcmClient();
    const pushAdapter = new PushChannelAdapter(fcm, config, deviceTokens);
    registry = new ChannelAdapterRegistry([pushAdapter]);
    dispatch = new NotificationDispatchService(
      db,
      registry,
      deviceTokens,
      config,
    );
    preferences = new PreferencesService(db, config);
    routing = new ChannelRoutingService(preferences);
  });

  afterAll(async () => {
    await db?.destroy().catch(() => undefined);
    if (dbSetupDone) {
      await dropTestDatabase(DB_URL!).catch(() => undefined);
    }
  });

  // ----- helpers -----------------------------------------------------------

  function newRawToken(): string {
    return `fcm-${randomUUID()}-${randomUUID()}`;
  }

  async function seedNotification(
    userId: string | null,
    channel: 'PUSH' | 'EMAIL',
    overrides: Partial<{ type: string; content: string; status: string }> = {},
  ): Promise<string> {
    const rows = (await db.query(
      `INSERT INTO notifications (user_id, type, channel, status, content, trace_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        userId,
        overrides.type ?? 'AUCTION_ACTIVITY',
        channel,
        overrides.status ?? 'PENDING',
        overrides.content ?? 'You were outbid on an auction',
        `trace-${randomUUID()}`,
      ],
    )) as Array<{ id: string }>;
    return rows[0].id;
  }

  async function notificationRow(id: string) {
    const rows = (await db.query(
      `SELECT status, sent_at FROM notifications WHERE id = $1`,
      [id],
    )) as Array<{ status: string; sent_at: Date | null }>;
    return rows[0];
  }

  async function attemptRows(notificationId: string) {
    return (await db.query(
      `SELECT attempt_no, status, error_code, error_detail
       FROM delivery_attempts
       WHERE notification_id = $1
       ORDER BY attempt_no`,
      [notificationId],
    )) as unknown as Array<{
      attempt_no: number;
      status: string;
      error_code: string | null;
      error_detail: string | null;
    }>;
  }

  async function deviceResultRows(notificationId: string) {
    return (await db.query(
      `SELECT d.attempt_no, v.token_sha256, v.device_token_id, v.status, v.error_code
       FROM delivery_attempt_devices v
       JOIN delivery_attempts d ON d.id = v.attempt_id
       WHERE v.notification_id = $1
       ORDER BY d.attempt_no, v.token_sha256`,
      [notificationId],
    )) as unknown as Array<{
      attempt_no: number;
      token_sha256: string;
      device_token_id: string | null;
      status: string;
      error_code: string | null;
    }>;
  }

  async function deviceTokenRowsBySha(sha256: string) {
    return (await db.query(
      `SELECT id, user_id, platform FROM device_tokens WHERE token_sha256 = $1`,
      [sha256],
    )) as unknown as Array<{ id: string; user_id: string; platform: string }>;
  }

  async function expectPgError(
    promise: Promise<unknown>,
    sqlState: string,
  ): Promise<void> {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).not.toBeNull();
    expect((error as { code?: string }).code).toBe(sqlState);
  }

  // ----- schema constraints (real PostgreSQL) ------------------------------

  describe('schema', () => {
    it('enforces UNIQUE token_sha256, platform CHECK and device-result CHECK/FK', async () => {
      const userId = randomUUID();
      const raw = newRawToken();
      await deviceTokens.register(userId, { token: raw, platform: 'ANDROID' });

      // Global uniqueness on the sha256 lookup key (23505).
      await expectPgError(
        db.query(
          `INSERT INTO device_tokens (user_id, token_sha256, token_encrypted, platform)
           VALUES ($1, $2, 'x', 'IOS')`,
          [randomUUID(), sha256Token(raw)],
        ),
        '23505',
      );
      // Platform CHECK (23514).
      await expectPgError(
        db.query(
          `INSERT INTO device_tokens (user_id, token_sha256, token_encrypted, platform)
           VALUES ($1, $2, 'x', 'BLACKBERRY')`,
          [randomUUID(), sha256Token(newRawToken())],
        ),
        '23514',
      );

      const notificationId = await seedNotification(userId, 'PUSH');
      const attempt = (await db.query(
        `INSERT INTO delivery_attempts (notification_id, attempt_no, channel, status)
         VALUES ($1, 1, 'PUSH', 'FAILED') RETURNING id`,
        [notificationId],
      )) as Array<{ id: string }>;

      // UNIQUE (notification_id, attempt_no): the constraint the two-phase
      // claim serializes against (23505).
      await expectPgError(
        db.query(
          `INSERT INTO delivery_attempts (notification_id, attempt_no, channel, status)
           VALUES ($1, 1, 'PUSH', 'FAILED')`,
          [notificationId],
        ),
        '23505',
      );
      // Device result status CHECK (23514).
      await expectPgError(
        db.query(
          `INSERT INTO delivery_attempt_devices
             (attempt_id, notification_id, device_token_id, token_sha256, status)
           VALUES ($1, $2, NULL, $3, 'MAYBE')`,
          [attempt[0].id, notificationId, sha256Token(raw)],
        ),
        '23514',
      );
      // FK to delivery_attempts (23503).
      await expectPgError(
        db.query(
          `INSERT INTO delivery_attempt_devices
             (attempt_id, notification_id, device_token_id, token_sha256, status)
           VALUES ($1, $2, NULL, $3, 'SENT')`,
          [randomUUID(), notificationId, sha256Token(raw)],
        ),
        '23503',
      );

      // ON DELETE CASCADE from notifications through attempts to device rows.
      await db.query(
        `INSERT INTO delivery_attempt_devices
           (attempt_id, notification_id, device_token_id, token_sha256, status)
         VALUES ($1, $2, NULL, $3, 'SENT')`,
        [attempt[0].id, notificationId, sha256Token(raw)],
      );
      await db.query(`DELETE FROM notifications WHERE id = $1`, [
        notificationId,
      ]);
      const attempts = await attemptRows(notificationId);
      const devices = await deviceResultRows(notificationId);
      expect(attempts).toHaveLength(0);
      expect(devices).toHaveLength(0);
    });
  });

  // ----- device token storage ----------------------------------------------

  describe('device tokens', () => {
    it('stores sha256 + ciphertext at rest and never the raw token', async () => {
      const userId = randomUUID();
      const raw = newRawToken();

      const registered = await deviceTokens.register(userId, {
        token: raw,
        platform: 'IOS',
      });
      expect(registered.inserted).toBe(true);
      expect(registered.ownershipTransferred).toBe(false);

      const rows = (await db.query(
        `SELECT token_sha256, token_encrypted FROM device_tokens WHERE id = $1`,
        [registered.id],
      )) as Array<{ token_sha256: string; token_encrypted: string }>;
      expect(rows[0].token_sha256.trim()).toBe(sha256Token(raw));
      expect(rows[0].token_encrypted).not.toContain(raw);
      expect(JSON.stringify(rows[0])).not.toContain(raw);

      const sendable = await deviceTokens.listForSend(userId);
      expect(sendable).toHaveLength(1);
      expect(sendable[0].token).toBe(raw); // decrypted in memory only
    });

    it('transfers ownership when another user registers the same device', async () => {
      const userA = randomUUID();
      const userB = randomUUID();
      const raw = newRawToken();

      await deviceTokens.register(userA, { token: raw, platform: 'ANDROID' });
      const second = await deviceTokens.register(userB, {
        token: raw,
        platform: 'ANDROID',
      });

      expect(second.inserted).toBe(false);
      expect(second.ownershipTransferred).toBe(true);

      const rows = await deviceTokenRowsBySha(sha256Token(raw));
      expect(rows).toHaveLength(1); // globally unique: no second row
      expect(rows[0].user_id).toBe(userB);
      await expect(deviceTokens.listForSend(userA)).resolves.toHaveLength(0);
      await expect(deviceTokens.listForSend(userB)).resolves.toHaveLength(1);
    });

    it('unregister only deletes the caller-owned row', async () => {
      const userA = randomUUID();
      const userB = randomUUID();
      const raw = newRawToken();
      const registered = await deviceTokens.register(userA, {
        token: raw,
        platform: 'WEB',
      });

      await expect(deviceTokens.unregister(userB, registered.id)).resolves.toBe(
        false,
      );
      await expect(
        deviceTokenRowsBySha(sha256Token(raw)),
      ).resolves.toHaveLength(1);
      await expect(deviceTokens.unregister(userA, registered.id)).resolves.toBe(
        true,
      );
      await expect(
        deviceTokenRowsBySha(sha256Token(raw)),
      ).resolves.toHaveLength(0);
    });
  });

  // ----- channel routing against real preference rows -----------------------

  describe('channel routing', () => {
    it('drops channels the user opted out of for optional types', async () => {
      const userId = randomUUID();
      // Materialize defaults, then opt out of push for auction activity.
      await routing.routeChannels({ userId, eventType: 'Outbid' });
      await preferences.updatePreferences(userId, [
        { type: 'AUCTION_ACTIVITY', channel: 'PUSH', enabled: false },
      ]);

      await expect(
        routing.routeChannels({ userId, eventType: 'Outbid' }),
      ).resolves.toEqual(['EMAIL']);
      // Other types are untouched by that opt-out.
      await expect(
        routing.routeChannels({ userId, eventType: 'AuctionWon' }),
      ).resolves.toEqual(['EMAIL', 'PUSH']);
    });

    it('routes mandatory transactional types regardless of a stored opt-out', async () => {
      const userId = randomUUID();
      // Simulate a stored opt-out from before the mandatory flag was turned
      // on (the API rejects such a change while the flag is on).
      await preferences.ensureDefaults(userId);
      await db.query(
        `UPDATE notification_preferences SET enabled = false
         WHERE user_id = $1 AND notification_type = 'ORDER'`,
        [userId],
      );

      await expect(
        routing.routeChannels({ userId, eventType: 'OrderCreated' }),
      ).resolves.toEqual(['EMAIL', 'PUSH']);
    });

    it('obeys the global channel switch even for mandatory types', async () => {
      const userId = randomUUID();
      envMap.PUSH_NOTIFICATION_ENABLED = 'false';
      try {
        await expect(
          routing.routeChannels({ userId, eventType: 'OrderCreated' }),
        ).resolves.toEqual(['EMAIL']);
      } finally {
        envMap.PUSH_NOTIFICATION_ENABLED = 'true';
      }
    });

    it('routes unmapped events to no channels', async () => {
      const userId = randomUUID();
      await expect(
        routing.routeChannels({ userId, eventType: 'BidPlaced' }),
      ).resolves.toEqual([]);
    });
  });

  // ----- dispatch: happy path and statuses ----------------------------------

  describe('dispatch', () => {
    it('records SENT + sent_at and per-device rows without leaking the raw token', async () => {
      fcm.reset();
      const userId = randomUUID();
      const rawA = newRawToken();
      const rawB = newRawToken();
      await deviceTokens.register(userId, { token: rawA, platform: 'ANDROID' });
      await deviceTokens.register(userId, { token: rawB, platform: 'IOS' });
      const notificationId = await seedNotification(userId, 'PUSH');

      const outcome = await dispatch.dispatch(notificationId);

      expect(outcome).toMatchObject({
        status: 'SENT',
        attemptNo: 1,
        notificationStatus: 'SENT',
        classification: null,
        errorCode: null,
      });
      expect(fcm.calls).toHaveLength(1);
      expect(fcm.calls[0].tokens.sort()).toEqual([rawA, rawB].sort());

      const notification = await notificationRow(notificationId);
      expect(notification.status).toBe('SENT');
      expect(notification.sent_at).not.toBeNull();

      const attempts = await attemptRows(notificationId);
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({
        attempt_no: 1,
        status: 'SENT',
        error_code: null,
      });

      const devices = await deviceResultRows(notificationId);
      expect(devices).toHaveLength(2);
      expect(devices.every((row) => row.status === 'SENT')).toBe(true);

      // No raw token material anywhere in the delivery tables.
      const persisted = JSON.stringify({ attempts, devices });
      expect(persisted).not.toContain(rawA);
      expect(persisted).not.toContain(rawB);
    });

    it('keeps the notification PENDING on transient failure, then retries ONLY the failed device', async () => {
      fcm.reset();
      const userId = randomUUID();
      const rawA = newRawToken(); // will succeed
      const rawB = newRawToken(); // transient failure, retried later
      const rawC = newRawToken(); // confirmed dead, removed, never retried
      await deviceTokens.register(userId, { token: rawA, platform: 'ANDROID' });
      await deviceTokens.register(userId, { token: rawB, platform: 'ANDROID' });
      await deviceTokens.register(userId, { token: rawC, platform: 'IOS' });
      fcm.resultsByToken.set(rawB, {
        success: false,
        errorCode: 'messaging/unavailable',
      });
      fcm.resultsByToken.set(rawC, {
        success: false,
        errorCode: 'messaging/registration-token-not-registered',
      });
      const notificationId = await seedNotification(userId, 'PUSH');

      const first = await dispatch.dispatch(notificationId);
      expect(first.status).toBe('PENDING_RETRY');
      expect(first.classification).toBe('transient');
      expect(first.errorCode).toBe('UNAVAILABLE');

      const afterFirst = await notificationRow(notificationId);
      expect(afterFirst.status).toBe('PENDING');
      expect(afterFirst.sent_at).toBeNull();

      const attemptsAfterFirst = await attemptRows(notificationId);
      expect(attemptsAfterFirst[0].status).toBe('PARTIAL');
      expect(JSON.parse(attemptsAfterFirst[0].error_detail!)).toEqual({
        targets: 3,
        sent: 1,
        failedTransient: 1,
        failedPermanent: 1,
        errorCodes: ['UNAVAILABLE', 'UNREGISTERED'],
      });

      // The confirmed-dead token was auto-removed; the others remain.
      await expect(
        deviceTokenRowsBySha(sha256Token(rawC)),
      ).resolves.toHaveLength(0);
      await expect(
        deviceTokenRowsBySha(sha256Token(rawA)),
      ).resolves.toHaveLength(1);

      const devicesAfterFirst = await deviceResultRows(notificationId);
      expect(devicesAfterFirst).toHaveLength(3);
      expect(
        devicesAfterFirst.find(
          (row) => row.token_sha256.trim() === sha256Token(rawC),
        ),
      ).toMatchObject({
        status: 'FAILED',
        error_code: 'UNREGISTERED',
        device_token_id: expect.any(String),
      });

      // Retry: only rawB may be sent again. rawA was delivered, rawC is dead.
      fcm.reset();
      const second = await dispatch.dispatch(notificationId);
      expect(second.status).toBe('SENT');
      expect(second.attemptNo).toBe(2);
      expect(fcm.calls).toHaveLength(1);
      expect(fcm.calls[0].tokens).toEqual([rawB]);

      const afterSecond = await notificationRow(notificationId);
      expect(afterSecond.status).toBe('SENT');
      expect(afterSecond.sent_at).not.toBeNull();

      const attempts = await attemptRows(notificationId);
      expect(attempts.map((row) => row.attempt_no)).toEqual([1, 2]);
      expect(attempts[1].status).toBe('SENT');

      const retryDevices = (await deviceResultRows(notificationId)).filter(
        (row) => row.attempt_no === 2,
      );
      expect(retryDevices).toHaveLength(1);
      expect(retryDevices[0]).toMatchObject({
        token_sha256: sha256Token(rawB),
        status: 'SENT',
      });
    });

    it('is terminal SENT when only permanent failures remain, then skips re-dispatch', async () => {
      fcm.reset();
      const userId = randomUUID();
      const rawA = newRawToken();
      const rawB = newRawToken();
      await deviceTokens.register(userId, { token: rawA, platform: 'ANDROID' });
      await deviceTokens.register(userId, { token: rawB, platform: 'IOS' });
      fcm.resultsByToken.set(rawB, {
        success: false,
        errorCode: 'messaging/registration-token-not-registered',
      });
      const notificationId = await seedNotification(userId, 'PUSH');

      const outcome = await dispatch.dispatch(notificationId);

      // One device received it; the other failure is permanent (dead token
      // removed): nothing retryable remains -> terminal SENT.
      expect(outcome.status).toBe('SENT');
      expect(outcome.classification).toBeNull();
      const attempts = await attemptRows(notificationId);
      expect(attempts).toHaveLength(1);
      expect(attempts[0].status).toBe('PARTIAL');

      const again = await dispatch.dispatch(notificationId);
      expect(again.status).toBe('SKIPPED_TERMINAL');
      expect(await attemptRows(notificationId)).toHaveLength(1);
      expect(fcm.calls).toHaveLength(1); // no duplicate send
    });

    it('keeps tokens on SENDER_ID_MISMATCH and fails terminally (all permanent)', async () => {
      fcm.reset();
      const userId = randomUUID();
      const raw = newRawToken();
      await deviceTokens.register(userId, { token: raw, platform: 'ANDROID' });
      fcm.resultsByToken.set(raw, {
        success: false,
        errorCode: 'messaging/sender-id-mismatch',
      });
      const notificationId = await seedNotification(userId, 'PUSH');

      const outcome = await dispatch.dispatch(notificationId);

      expect(outcome.status).toBe('FAILED');
      expect(outcome.classification).toBe('permanent');
      expect(outcome.errorCode).toBe('SENDER_ID_MISMATCH');
      // Credential/project problem: the token itself is NOT deleted.
      await expect(
        deviceTokenRowsBySha(sha256Token(raw)),
      ).resolves.toHaveLength(1);
      const notification = await notificationRow(notificationId);
      expect(notification.status).toBe('FAILED');
      expect(notification.sent_at).toBeNull();
    });

    it('records PUSH_NO_DEVICES as permanent when the user has no devices', async () => {
      fcm.reset();
      const notificationId = await seedNotification(randomUUID(), 'PUSH');

      const outcome = await dispatch.dispatch(notificationId);

      expect(outcome).toMatchObject({
        status: 'FAILED',
        attemptNo: 1,
        errorCode: 'PUSH_NO_DEVICES',
        classification: 'permanent',
      });
      const attempts = await attemptRows(notificationId);
      expect(attempts[0].status).toBe('FAILED');
      expect(JSON.parse(attempts[0].error_detail!)).toEqual({
        error: 'PUSH_NO_DEVICES',
      });
      expect(fcm.calls).toHaveLength(0);
      expect(await deviceResultRows(notificationId)).toHaveLength(0);
    });

    it('fails EMAIL permanently with CHANNEL_ADAPTER_NOT_REGISTERED while PUSH keeps working', async () => {
      fcm.reset();
      // NEB-75 has not shipped the EMAIL adapter: the registry must tolerate
      // its absence (no bootstrap failure) and only fail EMAIL notifications.
      expect(registry.has('EMAIL')).toBe(false);
      expect(registry.has('PUSH')).toBe(true);

      const userId = randomUUID();
      const emailNotificationId = await seedNotification(userId, 'EMAIL', {
        type: 'ORDER',
      });
      const emailOutcome = await dispatch.dispatch(emailNotificationId);
      expect(emailOutcome).toMatchObject({
        status: 'FAILED',
        errorCode: 'CHANNEL_ADAPTER_NOT_REGISTERED',
        classification: 'permanent',
      });
      expect((await notificationRow(emailNotificationId)).status).toBe(
        'FAILED',
      );

      // PUSH is unaffected by the missing EMAIL adapter.
      const raw = newRawToken();
      await deviceTokens.register(userId, { token: raw, platform: 'WEB' });
      const pushNotificationId = await seedNotification(userId, 'PUSH');
      const pushOutcome = await dispatch.dispatch(pushNotificationId);
      expect(pushOutcome.status).toBe('SENT');
    });

    it('masks raw tokens out of error_detail when the adapter throws', async () => {
      fcm.reset();
      const userId = randomUUID();
      const raw = newRawToken();
      await deviceTokens.register(userId, { token: raw, platform: 'ANDROID' });
      fcm.throwError = new Error(`send failed for ${raw} (socket hang up)`);
      const notificationId = await seedNotification(userId, 'PUSH');

      const outcome = await dispatch.dispatch(notificationId);

      // Unknown adapter failure -> transient: NEB-77 may retry.
      expect(outcome.status).toBe('PENDING_RETRY');
      expect(outcome.classification).toBe('transient');
      expect(outcome.errorCode).toBe('ADAPTER_ERROR');
      const attempts = await attemptRows(notificationId);
      const detail = attempts[0].error_detail!;
      expect(detail).toContain('ADAPTER_ERROR');
      expect(detail).toContain('[REDACTED]');
      expect(detail).not.toContain(raw);
      expect((await notificationRow(notificationId)).status).toBe('PENDING');
    });

    it('resolves SENT from history when the last transient device vanished before the retry', async () => {
      fcm.reset();
      const userId = randomUUID();
      const rawA = newRawToken(); // sent on attempt 1
      const rawB = newRawToken(); // transient failure, then unregistered
      await deviceTokens.register(userId, { token: rawA, platform: 'ANDROID' });
      const bRegistration = await deviceTokens.register(userId, {
        token: rawB,
        platform: 'IOS',
      });
      fcm.resultsByToken.set(rawB, {
        success: false,
        errorCode: 'messaging/unavailable',
      });
      const notificationId = await seedNotification(userId, 'PUSH');

      const first = await dispatch.dispatch(notificationId);
      expect(first.status).toBe('PENDING_RETRY');

      // The user unregisters device B before NEB-77 retries.
      await expect(
        deviceTokens.unregister(userId, bRegistration.id),
      ).resolves.toBe(true);

      fcm.reset();
      const second = await dispatch.dispatch(notificationId);

      // Nothing retryable is left; device A received it -> SENT from history
      // (aggregate PUSH_NO_DEVICES attempt, but the notification is terminal
      // SENT and no device is ever re-sent to).
      expect(second.status).toBe('SENT');
      expect(second.errorCode).toBe('PUSH_NO_DEVICES');
      expect(fcm.calls).toHaveLength(0);
      const notification = await notificationRow(notificationId);
      expect(notification.status).toBe('SENT');
      expect(notification.sent_at).not.toBeNull();
    });
  });

  // ----- concurrency ---------------------------------------------------------

  describe('concurrent dispatch', () => {
    it('skips the second dispatcher while an attempt is in flight, then renumbers safely', async () => {
      fcm.reset();
      const userId = randomUUID();
      const raw = newRawToken();
      await deviceTokens.register(userId, { token: raw, platform: 'ANDROID' });
      const notificationId = await seedNotification(userId, 'PUSH');

      let releaseGate!: () => void;
      fcm.gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      fcm.resultsByToken.set(raw, {
        success: false,
        errorCode: 'messaging/unavailable',
      });

      // First dispatch blocks inside the FCM call (claim already committed).
      const first = dispatch.dispatch(notificationId);
      await waitFor(() => fcm.calls.length === 1);

      // Second dispatch must NOT create a parallel attempt or re-send.
      const second = await dispatch.dispatch(notificationId);
      expect(second.status).toBe('SKIPPED_IN_FLIGHT');
      expect(await attemptRows(notificationId)).toHaveLength(1);
      expect(fcm.calls).toHaveLength(1);

      releaseGate();
      const firstOutcome = await first;
      expect(firstOutcome.status).toBe('PENDING_RETRY');
      expect(firstOutcome.attemptNo).toBe(1);

      // After finalization the retry claims attempt_no 2 (MAX+1 under the row
      // lock): the unique (notification_id, attempt_no) constraint holds.
      fcm.reset();
      const third = await dispatch.dispatch(notificationId);
      expect(third.attemptNo).toBe(2);
      expect(third.status).toBe('SENT');
      const attempts = await attemptRows(notificationId);
      expect(attempts.map((row) => row.attempt_no)).toEqual([1, 2]);
      expect(attempts.map((row) => row.status)).toEqual(['FAILED', 'SENT']);
    });

    it('serializes truly parallel dispatches on the notification row lock', async () => {
      fcm.reset();
      const userId = randomUUID();
      const raw = newRawToken();
      await deviceTokens.register(userId, { token: raw, platform: 'ANDROID' });
      const notificationId = await seedNotification(userId, 'PUSH');

      // No gate: both dispatches race; the row lock must serialize them so
      // exactly one claims attempt 1 and the other skips (in flight or
      // terminal), never a unique violation.
      const outcomes = await Promise.all([
        dispatch.dispatch(notificationId),
        dispatch.dispatch(notificationId),
      ]);

      const statuses = outcomes.map((outcome) => outcome.status).sort();
      expect(statuses[0]).toBe('SENT');
      expect(['SKIPPED_IN_FLIGHT', 'SKIPPED_TERMINAL']).toContain(statuses[1]);
      const attempts = await attemptRows(notificationId);
      expect(attempts).toHaveLength(1);
      expect(attempts[0].attempt_no).toBe(1);
      expect(fcm.calls).toHaveLength(1); // exactly one real send
    });
  });
});
