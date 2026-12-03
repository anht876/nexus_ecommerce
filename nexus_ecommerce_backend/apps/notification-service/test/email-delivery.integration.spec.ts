/**
 * NEB-75 integration tests: real PostgreSQL (dedicated nexus_test_notification
 * database). SendGrid is faked at the EmailClient boundary (no real provider
 * account in tests); the webhook HTTP layer runs a real Nest application with
 * rawBody and REAL ECDSA signature verification (keypair generated per run).
 * Everything else — schema constraints, template rendering from seeded rows,
 * delivery state machine, webhook idempotency and the retry cap — runs
 * against the real database.
 *
 * Verifies what mock-only tests cannot:
 * - user_contacts: UNIQUE user_id, seeding from the UserRegistered handler
 *   inside a real transaction (idempotent on replay);
 * - email_templates: seeded GENERIC vi/en rows, UNIQUE (key, version, locale),
 *   version CHECK;
 * - email_deliveries: status CHECK, UNIQUE provider_message_id, FK cascade
 *   with notifications, masked recipient at rest (raw email never stored);
 * - email_delivery_events: UNIQUE sg_event_id — the webhook idempotency gate;
 * - dispatch EMAIL: SENT with provider id, permanent failures
 *   (EMAIL_NO_RECIPIENT, TEMPLATE_VARS_MISSING) terminate immediately;
 * - retry cap: transient failures retry up to NOTIFICATION_RETRY_LIMIT (3);
 *   the 4th dispatch performs NO send, records RETRY_LIMIT_EXCEEDED and the
 *   notification becomes FAILED; further dispatches skip as terminal;
 * - webhook over HTTP: valid signature 200 + SENT->DELIVERED/BOUNCED forward
 *   only, replay deduplicated, tampered/absent signature rejected (401),
 *   malformed body 400, unconfigured key 503, unmatched message ids ignored,
 *   stored payload masked and whitelisted.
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

import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import pg from 'pg';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ExpressAdapter } from '@nestjs/platform-express';
import express from 'express';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import { ChannelAdapterRegistry } from '../src/channels/channel-registry.js';
import { NotificationDispatchService } from '../src/channels/dispatch.service.js';
import { EmailChannelAdapter } from '../src/channels/email/email-adapter.js';
import type {
  EmailClient,
  EmailMessage,
  EmailSendOutcome,
} from '../src/channels/email/email-client.js';
import { EmailTemplateService } from '../src/channels/email/email-template.service.js';
import { sha256Email } from '../src/channels/email/email-masking.js';
import { UserContactsService } from '../src/contacts/user-contacts.service.js';
import type { DeviceTokensService } from '../src/device-tokens/device-tokens.service.js';
import { PreferencesService } from '../src/preferences/preferences.service.js';
import { UserRegisteredHandler } from '../src/preferences/user-registered.handler.js';
import { EmailWebhookController } from '../src/email-webhook/email-webhook.controller.js';
import { EmailWebhookService } from '../src/email-webhook/email-webhook.service.js';
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
} from '../src/email-webhook/sendgrid-signature.js';
import {
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationTestDatabaseUrl,
} from '../src/database/database-url.js';
import { createNotificationDataSource } from '../src/database/data-source.js';
import {
  ensureDatabaseExists,
  runMigrationsCommand,
} from '../src/database/runner.js';
import type { EventEnvelope } from '@nexus/event-bus';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const RECIPIENT = 'nguyen.van.a@example.com';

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
      `NEB-75 integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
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
  let pool: { end: Promise<void> } | undefined;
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

/** SendGrid stand-in: canned outcomes, records every call. */
class FakeEmailClient implements EmailClient {
  readonly calls: EmailMessage[] = [];
  outcome: EmailSendOutcome = { accepted: true, providerMessageId: null };
  /** Per-call queue; when non-empty each send shifts one outcome. */
  scripted: EmailSendOutcome[] = [];

  async send(message: EmailMessage): Promise<EmailSendOutcome> {
    this.calls.push(message);
    if (this.scripted.length > 0) return this.scripted.shift()!;
    return this.outcome;
  }

  reset(): void {
    this.calls.length = 0;
    this.scripted.length = 0;
    this.outcome = { accepted: true, providerMessageId: null };
  }
}

// Webhook signing keypair, generated per run (never a committed credential).
const { privateKey: webhookPrivateKey, publicKey: webhookPublicKey } =
  generateKeyPairSync('ec', { namedCurve: 'P-256' });
const WEBHOOK_PUBLIC_KEY_B64 = webhookPublicKey
  .export({ format: 'der', type: 'spki' })
  .toString('base64');

function signWebhookBody(timestamp: string, rawBody: string): string {
  return createSign('SHA256')
    .update(
      Buffer.concat([
        Buffer.from(timestamp, 'utf8'),
        Buffer.from(rawBody, 'utf8'),
      ]),
    )
    .sign({ key: webhookPrivateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64');
}

const envMap: Record<string, string> = {
  SENDGRID_API_KEY: 'SG.test-key',
  EMAIL_FROM_ADDRESS: 'no-reply@nexus.test',
  EMAIL_DEFAULT_LOCALE: 'vi',
  NOTIFICATION_RETRY_LIMIT: '3',
  TRANSACTIONAL_NOTIFICATION_MANDATORY: 'true',
  EMAIL_NOTIFICATION_ENABLED: 'true',
  PUSH_NOTIFICATION_ENABLED: 'true',
  SENDGRID_WEBHOOK_PUBLIC_KEY: WEBHOOK_PUBLIC_KEY_B64,
};
const config = {
  get: (key: string) => envMap[key],
} as unknown as ConfigService;

describe('NEB-75 email delivery (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let emailClient: FakeEmailClient;
  let dispatch: NotificationDispatchService;
  let contacts: UserContactsService;
  let webhookApp: INestApplication;
  let unconfiguredWebhookApp: INestApplication;

  beforeAll(async () => {
    // Fail loudly instead of skipping: a green run must mean a real run.
    if (!pgAvailable) {
      throw new Error(
        `NEB-75 integration cannot run: PostgreSQL reachable=${pgAvailable} (url configured=${
          DB_URL !== undefined
        }). Configure NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) in the repo-root .env and start PostgreSQL, then re-run.`,
      );
    }
    await ensureDatabaseExists(DB_URL!);
    dbSetupDone = true;
    await runMigrationsCommand(DB_URL!);
    db = createNotificationDataSource(DB_URL!);
    await db.initialize();

    contacts = new UserContactsService(db);
    const templates = new EmailTemplateService(db, config);
    emailClient = new FakeEmailClient();
    const emailAdapter = new EmailChannelAdapter(
      emailClient,
      config,
      db,
      templates,
      contacts,
    );
    const registry = new ChannelAdapterRegistry([emailAdapter]);
    // PUSH target resolution is never reached (EMAIL-only registry/rows), so
    // a list-only stub satisfies the constructor.
    const deviceTokens = {
      listForSend: async () => [],
    } as unknown as DeviceTokensService;
    dispatch = new NotificationDispatchService(
      db,
      registry,
      deviceTokens,
      config,
    );

    // Real HTTP application for the webhook (rawBody is required for the
    // ECDSA signature over the exact bytes). An explicit ExpressAdapter is
    // used because createNestApplication(undefined, {rawBody}) does not
    // enable the raw-body capture, while a concrete express instance does.
    const moduleRef = await Test.createTestingModule({
      controllers: [EmailWebhookController],
      providers: [
        EmailWebhookService,
        { provide: ConfigService, useValue: config },
        { provide: DataSource, useValue: db },
      ],
    }).compile();
    webhookApp = moduleRef.createNestApplication(
      new ExpressAdapter(express()),
      { rawBody: true },
    );
    // Mirror the production HTTP pipeline so response bodies are wrapped the
    // same way ({ data, meta, error }) the real service returns.
    webhookApp.useGlobalInterceptors(new ApiResponseInterceptor());
    webhookApp.useGlobalFilters(new ApiExceptionFilter());
    await webhookApp.init();

    // Second app whose config lacks the verification key (503 path).
    const unconfiguredModule = await Test.createTestingModule({
      controllers: [EmailWebhookController],
      providers: [
        EmailWebhookService,
        {
          provide: ConfigService,
          useValue: { get: () => undefined } as unknown as ConfigService,
        },
        { provide: DataSource, useValue: db },
      ],
    }).compile();
    unconfiguredWebhookApp = unconfiguredModule.createNestApplication(
      new ExpressAdapter(express()),
      { rawBody: true },
    );
    unconfiguredWebhookApp.useGlobalInterceptors(new ApiResponseInterceptor());
    unconfiguredWebhookApp.useGlobalFilters(new ApiExceptionFilter());
    await unconfiguredWebhookApp.init();
  });

  afterAll(async () => {
    await webhookApp?.close().catch(() => undefined);
    await unconfiguredWebhookApp?.close().catch(() => undefined);
    await db?.destroy().catch(() => undefined);
    if (dbSetupDone) {
      await dropTestDatabase(DB_URL!).catch(() => undefined);
    }
  });

  // ----- helpers -----------------------------------------------------------

  async function seedContact(userId: string, email = RECIPIENT): Promise<void> {
    await contacts.upsert(userId, email);
  }

  async function seedNotification(
    userId: string | null,
    overrides: Partial<{ type: string; content: string; status: string }> = {},
  ): Promise<string> {
    const rows = (await db.query(
      `INSERT INTO notifications (user_id, type, channel, status, content, trace_id)
       VALUES ($1, $2, 'EMAIL', $3, $4, $5)
       RETURNING id`,
      [
        userId,
        overrides.type ?? 'AUCTION_ACTIVITY',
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

  async function deliveryRows(notificationId: string) {
    return (await db.query(
      `SELECT id, provider_message_id, recipient_email_masked, template_key,
              template_version, locale, status, error_code, sent_at
       FROM email_deliveries
       WHERE notification_id = $1
       ORDER BY created_at, id`,
      [notificationId],
    )) as unknown as Array<{
      id: string;
      provider_message_id: string | null;
      recipient_email_masked: string;
      template_key: string | null;
      template_version: number | null;
      locale: string | null;
      status: string;
      error_code: string | null;
      sent_at: Date | null;
    }>;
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
      `SELECT token_sha256, status, error_code
       FROM delivery_attempt_devices
       WHERE notification_id = $1
       ORDER BY created_at, id`,
      [notificationId],
    )) as unknown as Array<{
      token_sha256: string;
      status: string;
      error_code: string | null;
    }>;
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

  async function postWebhook(
    app: INestApplication,
    rawBody: string,
    options: {
      sign?: boolean;
      timestamp?: string;
      signatureOverride?: string;
    } = {},
  ) {
    const timestamp =
      options.timestamp ?? String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (options.sign !== false) {
      headers[SIGNATURE_HEADER] =
        options.signatureOverride ?? signWebhookBody(timestamp, rawBody);
      headers[TIMESTAMP_HEADER] = timestamp;
    }
    let req = request(app.getHttpServer())
      .post('/webhooks/sendgrid')
      .set('Content-Type', 'application/json')
      .set(headers);
    // Send the exact string bytes; the server verifies the signature over
    // req.rawBody, which the JSON body parser captures verbatim.
    req = req.send(rawBody);
    return req;
  }

  // ----- schema constraints (real PostgreSQL) ------------------------------

  describe('schema', () => {
    it('enforces user_contacts UNIQUE(user_id)', async () => {
      const userId = randomUUID();
      await seedContact(userId, 'first@example.com');
      await expectPgError(
        db.query(`INSERT INTO user_contacts (user_id, email) VALUES ($1, $2)`, [
          userId,
          'second@example.com',
        ]),
        '23505',
      );
      // Upsert path updates instead of violating.
      await seedContact(userId, 'updated@example.com');
      const rows = (await db.query(
        `SELECT email FROM user_contacts WHERE user_id = $1`,
        [userId],
      )) as Array<{ email: string }>;
      expect(rows[0].email).toBe('updated@example.com');
    });

    it('enforces email_deliveries status CHECK and UNIQUE provider_message_id', async () => {
      const notificationId = await seedNotification(randomUUID());
      const providerId = `sg-${randomUUID()}`;
      await db.query(
        `INSERT INTO email_deliveries (notification_id, recipient_email_masked, provider_message_id, status)
         VALUES ($1, 'n*****@example.com', $2, 'SENT')`,
        [notificationId, providerId],
      );
      await expectPgError(
        db.query(
          `INSERT INTO email_deliveries (notification_id, recipient_email_masked, provider_message_id, status)
           VALUES ($1, 'n*****@example.com', $2, 'SENT')`,
          [notificationId, providerId],
        ),
        '23505',
      );
      await expectPgError(
        db.query(
          `INSERT INTO email_deliveries (notification_id, recipient_email_masked, status)
           VALUES ($1, 'n*****@example.com', 'INBOX')`,
          [notificationId],
        ),
        '23514',
      );
    });

    it('cascades notification deletion to email_deliveries', async () => {
      const notificationId = await seedNotification(randomUUID());
      await db.query(
        `INSERT INTO email_deliveries (notification_id, recipient_email_masked, status)
         VALUES ($1, 'n*****@example.com', 'PENDING')`,
        [notificationId],
      );
      await db.query(`DELETE FROM notifications WHERE id = $1`, [
        notificationId,
      ]);
      expect(await deliveryRows(notificationId)).toHaveLength(0);
    });

    it('seeds GENERIC templates in vi and en with the required content var', async () => {
      const rows = (await db.query(
        `SELECT template_key, version, locale, required_vars
         FROM email_templates
         WHERE template_key = 'GENERIC'
         ORDER BY locale`,
      )) as unknown as Array<{
        template_key: string;
        version: number;
        locale: string;
        required_vars: string[];
      }>;
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.locale)).toEqual(['en', 'vi']);
      expect(rows[0].required_vars).toEqual(['content']);
    });

    it('enforces email_templates UNIQUE(key, version, locale) and version >= 1', async () => {
      await expectPgError(
        db.query(
          `INSERT INTO email_templates (template_key, version, locale, subject, body)
           VALUES ('GENERIC', 1, 'vi', 'dup', 'dup')`,
        ),
        '23505',
      );
      await expectPgError(
        db.query(
          `INSERT INTO email_templates (template_key, version, locale, subject, body)
           VALUES ('X', 0, 'vi', 'x', 'x')`,
        ),
        '23514',
      );
    });
  });

  // ----- contact seeding from UserRegistered --------------------------------

  describe('UserRegistered contact seeding', () => {
    it('stores the contact email in the same transaction and is idempotent', async () => {
      const userId = randomUUID();
      const preferences = new PreferencesService(db, config);
      const handler = new UserRegisteredHandler(preferences, contacts);
      const envelope = {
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
      } as EventEnvelope;

      await db.transaction((manager) => handler.handle({ envelope, manager }));
      // Replay (same or new eventId) must not fail or duplicate.
      await db.transaction((manager) => handler.handle({ envelope, manager }));

      const rows = (await db.query(
        `SELECT email FROM user_contacts WHERE user_id = $1`,
        [userId],
      )) as Array<{ email: string }>;
      expect(rows).toHaveLength(1);
      expect(rows[0].email).toBe('new.user@example.com');
    });
  });

  // ----- dispatch: EMAIL channel --------------------------------------------

  describe('dispatch EMAIL', () => {
    it('sends via the GENERIC vi template, records SENT and masks the recipient at rest', async () => {
      emailClient.reset();
      const userId = randomUUID();
      await seedContact(userId);
      const providerId = `sg-${randomUUID()}`;
      emailClient.outcome = { accepted: true, providerMessageId: providerId };
      const notificationId = await seedNotification(userId);

      const outcome = await dispatch.dispatch(notificationId);

      expect(outcome.status).toBe('SENT');
      expect(outcome.notificationStatus).toBe('SENT');
      expect(emailClient.calls).toHaveLength(1);
      expect(emailClient.calls[0].to).toBe(RECIPIENT);
      expect(emailClient.calls[0].subject).toContain('AUCTION_ACTIVITY');
      // Handlebars escaped the HTML part; the text part has no tags.
      expect(emailClient.calls[0].html).toContain('<h1>');
      expect(emailClient.calls[0].text).not.toContain('<h1>');

      const notification = await notificationRow(notificationId);
      expect(notification.status).toBe('SENT');
      expect(notification.sent_at).not.toBeNull();

      const deliveries = await deliveryRows(notificationId);
      expect(deliveries).toHaveLength(1);
      expect(deliveries[0].status).toBe('SENT');
      expect(deliveries[0].provider_message_id).toBe(providerId);
      expect(deliveries[0].recipient_email_masked).toBe('n*****@example.com');
      expect(deliveries[0].recipient_email_masked).not.toContain(RECIPIENT);
      expect(deliveries[0].template_key).toBe('GENERIC');
      expect(deliveries[0].locale).toBe('vi');

      const devices = await deviceResultRows(notificationId);
      expect(devices).toHaveLength(1);
      expect(devices[0].status).toBe('SENT');
      expect(devices[0].token_sha256).toBe(sha256Email(RECIPIENT));

      const attempts = await attemptRows(notificationId);
      expect(attempts).toHaveLength(1);
      expect(attempts[0].status).toBe('SENT');
    });

    it('fails permanently with EMAIL_NO_RECIPIENT when the user has no contact', async () => {
      emailClient.reset();
      const notificationId = await seedNotification(randomUUID());

      const outcome = await dispatch.dispatch(notificationId);

      expect(outcome.status).toBe('FAILED');
      expect(outcome.errorCode).toBe('EMAIL_NO_RECIPIENT');
      expect(outcome.classification).toBe('permanent');
      expect(emailClient.calls).toHaveLength(0);
      expect(await deliveryRows(notificationId)).toHaveLength(0);
      expect((await notificationRow(notificationId)).status).toBe('FAILED');
    });

    it('fails permanently with TEMPLATE_VARS_MISSING for a template whose required vars are absent', async () => {
      emailClient.reset();
      const userId = randomUUID();
      await seedContact(userId);
      const templateKey = `ORDER_VARS_${randomUUID().slice(0, 8)}`;
      await db.query(
        `INSERT INTO email_templates
           (template_key, version, locale, subject, body, required_vars)
         VALUES ($1, 1, 'vi', '{{orderId}}', '<p>{{orderId}}</p>', '["orderId"]')`,
        [templateKey],
      );
      const notificationId = await seedNotification(userId, {
        type: templateKey,
      });

      const outcome = await dispatch.dispatch(notificationId);

      expect(outcome.status).toBe('FAILED');
      expect(outcome.errorCode).toBe('TEMPLATE_VARS_MISSING');
      expect(emailClient.calls).toHaveLength(0);
      expect((await notificationRow(notificationId)).status).toBe('FAILED');
    });

    it('retries a transient provider failure and succeeds on the next attempt', async () => {
      emailClient.reset();
      const userId = randomUUID();
      await seedContact(userId);
      const notificationId = await seedNotification(userId);
      const providerId = `sg-${randomUUID()}`;
      emailClient.scripted = [
        { accepted: false, errorCode: 'EMAIL_PROVIDER_UNAVAILABLE' },
        { accepted: true, providerMessageId: providerId },
      ];

      const first = await dispatch.dispatch(notificationId);
      expect(first.status).toBe('PENDING_RETRY');
      expect(first.classification).toBe('transient');
      expect((await notificationRow(notificationId)).status).toBe('PENDING');
      const failedDeliveries = await deliveryRows(notificationId);
      expect(failedDeliveries[0].status).toBe('FAILED');
      expect(failedDeliveries[0].error_code).toBe('EMAIL_PROVIDER_UNAVAILABLE');

      const second = await dispatch.dispatch(notificationId);
      expect(second.status).toBe('SENT');
      expect((await notificationRow(notificationId)).status).toBe('SENT');
      const deliveries = await deliveryRows(notificationId);
      expect(deliveries).toHaveLength(2);
      expect(deliveries[1].status).toBe('SENT');
      expect(deliveries[1].provider_message_id).toBe(providerId);
      expect(emailClient.calls).toHaveLength(2);
    });
  });

  // ----- retry cap (NOTIFICATION_RETRY_LIMIT) --------------------------------

  describe('retry cap', () => {
    it('blocks the 4th send, records RETRY_LIMIT_EXCEEDED and terminates the notification', async () => {
      emailClient.reset();
      emailClient.outcome = {
        accepted: false,
        errorCode: 'EMAIL_PROVIDER_UNAVAILABLE',
      };
      const userId = randomUUID();
      await seedContact(userId);
      const notificationId = await seedNotification(userId);

      for (const expected of [
        'PENDING_RETRY',
        'PENDING_RETRY',
        'PENDING_RETRY',
      ]) {
        const outcome = await dispatch.dispatch(notificationId);
        expect(outcome.status).toBe(expected);
      }
      expect(emailClient.calls).toHaveLength(3);

      const fourth = await dispatch.dispatch(notificationId);
      expect(fourth.status).toBe('RETRY_LIMIT_EXCEEDED');
      expect(fourth.attemptNo).toBe(4);
      expect(fourth.errorCode).toBe('RETRY_LIMIT_EXCEEDED');
      expect(fourth.classification).toBe('permanent');
      // THE 4th send never happened.
      expect(emailClient.calls).toHaveLength(3);

      const notification = await notificationRow(notificationId);
      expect(notification.status).toBe('FAILED');

      const attempts = await attemptRows(notificationId);
      expect(attempts).toHaveLength(4);
      expect(attempts[3].attempt_no).toBe(4);
      expect(attempts[3].status).toBe('FAILED');
      expect(attempts[3].error_code).toBe('RETRY_LIMIT_EXCEEDED');

      // Terminal now: further dispatches skip without any new attempt.
      const fifth = await dispatch.dispatch(notificationId);
      expect(fifth.status).toBe('SKIPPED_TERMINAL');
      expect(emailClient.calls).toHaveLength(3);
      expect(await attemptRows(notificationId)).toHaveLength(4);
    });
  });

  // ----- webhook over HTTP (real signature verification) ----------------------

  describe('webhook endpoint', () => {
    async function sentDelivery(): Promise<{
      notificationId: string;
      providerId: string;
    }> {
      emailClient.reset();
      const userId = randomUUID();
      await seedContact(userId);
      const providerId = `sg-${randomUUID()}`;
      emailClient.outcome = { accepted: true, providerMessageId: providerId };
      const notificationId = await seedNotification(userId);
      const outcome = await dispatch.dispatch(notificationId);
      expect(outcome.status).toBe('SENT');
      return { notificationId, providerId };
    }

    it('200 + SENT->DELIVERED for a signed delivered event (message id with .filter suffix)', async () => {
      const { notificationId, providerId } = await sentDelivery();
      const body = JSON.stringify([
        {
          event: 'delivered',
          sg_event_id: `evt-${randomUUID()}`,
          // SendGrid appends ".filterX" to sg_message_id: matching must strip it.
          sg_message_id: `${providerId}.filter-abc123`,
          email: RECIPIENT,
          timestamp: Math.floor(Date.now() / 1000),
          smtp_id: 'smtp-should-not-be-stored',
          cert: 'should-not-be-stored',
        },
      ]);

      const response = await postWebhook(webhookApp, body);

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual({
        received: 1,
        stored: 1,
        duplicated: 0,
        unmatched: 0,
        transitioned: 1,
      });
      const deliveries = await deliveryRows(notificationId);
      expect(deliveries[0].status).toBe('DELIVERED');
      expect(deliveries[0].error_code).toBeNull();
      expect((await notificationRow(notificationId)).status).toBe('DELIVERED');

      // Stored payload: whitelisted + masked only.
      const events = (await db.query(
        `SELECT payload::text AS payload FROM email_delivery_events
         WHERE email_delivery_id = $1`,
        [deliveries[0].id],
      )) as unknown as Array<{ payload: string }>;
      expect(events).toHaveLength(1);
      expect(events[0].payload).not.toContain(RECIPIENT);
      expect(events[0].payload).not.toContain('smtp-should-not-be-stored');
      expect(events[0].payload).toContain('n*****@example.com');
    });

    it('is idempotent: replaying the same sg_event_id changes nothing', async () => {
      const { notificationId, providerId } = await sentDelivery();
      const sgEventId = `evt-${randomUUID()}`;
      const body = JSON.stringify([
        {
          event: 'delivered',
          sg_event_id: sgEventId,
          sg_message_id: providerId,
          email: RECIPIENT,
          timestamp: Math.floor(Date.now() / 1000),
        },
      ]);

      const first = await postWebhook(webhookApp, body);
      const replay = await postWebhook(webhookApp, body);

      expect(first.status).toBe(200);
      expect(replay.status).toBe(200);
      expect(replay.body.data).toMatchObject({ duplicated: 1, stored: 0 });
      const events = (await db.query(
        `SELECT id FROM email_delivery_events WHERE sg_event_id = $1`,
        [sgEventId],
      )) as unknown[];
      expect(events).toHaveLength(1);
      expect((await notificationRow(notificationId)).status).toBe('DELIVERED');
    });

    it('maps bounce to BOUNCED and never regresses a terminal delivery', async () => {
      const { notificationId, providerId } = await sentDelivery();

      const delivered = await postWebhook(
        webhookApp,
        JSON.stringify([
          {
            event: 'delivered',
            sg_event_id: `evt-${randomUUID()}`,
            sg_message_id: providerId,
            timestamp: Math.floor(Date.now() / 1000),
          },
        ]),
      );
      expect(delivered.status).toBe(200);

      // Late bounce after DELIVERED: stored, but the state must not regress.
      const late = await postWebhook(
        webhookApp,
        JSON.stringify([
          {
            event: 'bounce',
            sg_event_id: `evt-${randomUUID()}`,
            sg_message_id: providerId,
            reason: '550 mailbox unavailable',
            timestamp: Math.floor(Date.now() / 1000),
          },
        ]),
      );
      expect(late.status).toBe(200);
      expect(late.body.data).toMatchObject({ transitioned: 0, stored: 1 });

      expect((await deliveryRows(notificationId))[0].status).toBe('DELIVERED');
      expect((await notificationRow(notificationId)).status).toBe('DELIVERED');
    });

    it('moves SENT->BOUNCED on a bounce event', async () => {
      const { notificationId, providerId } = await sentDelivery();
      const response = await postWebhook(
        webhookApp,
        JSON.stringify([
          {
            event: 'bounce',
            sg_event_id: `evt-${randomUUID()}`,
            sg_message_id: providerId,
            reason: '550 no such user',
            timestamp: Math.floor(Date.now() / 1000),
          },
        ]),
      );
      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({ transitioned: 1 });
      expect((await deliveryRows(notificationId))[0].status).toBe('BOUNCED');
      expect((await notificationRow(notificationId)).status).toBe('BOUNCED');
    });

    it('ignores events whose sg_message_id matches no delivery', async () => {
      const response = await postWebhook(
        webhookApp,
        JSON.stringify([
          {
            event: 'delivered',
            sg_event_id: `evt-${randomUUID()}`,
            sg_message_id: `unknown-${randomUUID()}`,
            timestamp: Math.floor(Date.now() / 1000),
          },
        ]),
      );
      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({ unmatched: 1, stored: 1 });
    });

    it('rejects tampered bodies and wrong signatures with 401 (no state change)', async () => {
      const { notificationId, providerId } = await sentDelivery();
      const body = JSON.stringify([
        {
          event: 'delivered',
          sg_event_id: `evt-${randomUUID()}`,
          sg_message_id: providerId,
          timestamp: Math.floor(Date.now() / 1000),
        },
      ]);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const goodSignature = signWebhookBody(timestamp, body);

      // Tampered body under a valid signature for the ORIGINAL bytes.
      const tampered = body.replace('"delivered"', '"bounce__"');
      const tamperedResponse = await postWebhook(webhookApp, tampered, {
        timestamp,
        signatureOverride: goodSignature,
      });
      expect(tamperedResponse.status).toBe(401);

      // Garbage signature.
      const garbage = await postWebhook(webhookApp, body, {
        signatureOverride: Buffer.alloc(64, 1).toString('base64'),
      });
      expect(garbage.status).toBe(401);

      // Missing headers entirely.
      const missing = await postWebhook(webhookApp, body, { sign: false });
      expect(missing.status).toBe(400);

      expect((await deliveryRows(notificationId))[0].status).toBe('SENT');
    });

    it('answers 400 for a signed body that is not a JSON event array', async () => {
      const notJson = 'definitely-not-json';
      const notArray = JSON.stringify({ event: 'delivered' });
      expect((await postWebhook(webhookApp, notJson)).status).toBe(400);
      expect((await postWebhook(webhookApp, notArray)).status).toBe(400);
    });

    it('answers 503 when the verification key is not configured', async () => {
      const body = JSON.stringify([
        {
          event: 'delivered',
          sg_event_id: `evt-${randomUUID()}`,
          sg_message_id: 'whatever',
          timestamp: Math.floor(Date.now() / 1000),
        },
      ]);
      const response = await postWebhook(unconfiguredWebhookApp, body);
      expect(response.status).toBe(503);
    });
  });
});
