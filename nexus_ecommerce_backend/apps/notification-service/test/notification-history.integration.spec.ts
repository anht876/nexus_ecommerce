/**
 * NEB-73 integration tests: notification history HTTP API against real
 * PostgreSQL (dedicated nexus_test_notification database) and a real NestJS
 * HTTP pipeline (ValidationPipe + response interceptor + exception filter).
 * Verifies what mock-only tests cannot:
 * - the ownership scope enforced by the real queries: a user only ever sees
 *   their own notifications, and another user's id answers 404 like an
 *   unknown one (no existence leak);
 * - filters, pagination and unread counting against the real schema (including
 *   the NEB-73 title column and the partial unread index);
 * - mark-as-read semantics: idempotent single mark, bulk mark-all, 400 on a
 *   malformed id;
 * - RBAC over real HTTP: 401 without a token, 403 without NOTIFICATION.VIEW.
 *
 * Required configuration (no credentials are invented):
 *   NOTIFICATION_DATABASE_URL or COMMERCE_DATABASE_URL -> postgres URL used to
 *   derive postgresql://.../nexus_test_notification
 *
 * Safety: the test database is only created/dropped when its URL points at a
 * local host AND the database name is exactly nexus_test_notification.
 */
import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

// Load the repo-root .env BEFORE any config resolution below (explicit path:
// the suite may run from any cwd). Does not override existing variables.
loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import { JwtAuthGuard } from '../src/common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../src/common/privilege.guard.js';
import { createNotificationDataSource } from '../src/database/data-source.js';
import {
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationTestDatabaseUrl,
} from '../src/database/database-url.js';
import {
  ensureDatabaseExists,
  runMigrationsCommand,
} from '../src/database/runner.js';
import { NotificationHistoryController } from '../src/history/notification-history.controller.js';
import { NotificationHistoryService } from '../src/history/notification-history.service.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const JWT_SECRET = `test-secret-${randomUUID()}`;
// Mirror the guard's verification options exactly (it reads the same env).
const JWT_ISSUER = process.env.JWT_ISSUER || 'nexus-identity-service';
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || 'nexus-client';

/** Hard safety gate: only the local dedicated test database is ever touched. */
function assertSafeTestTarget(url: string): void {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !LOCAL_HOSTS.has(parsed.hostname) ||
    dbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `NEB-73 history integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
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

interface SeedOptions {
  type?: string;
  channel?: 'EMAIL' | 'PUSH';
  status?: string;
  title?: string;
  content?: string;
  sentAt?: string | null;
  readAt?: string | null;
  createdAt?: string;
}

describe('NEB-73 notification history API (integration)', () => {
  let db: DataSource;
  let dbSetupDone = false;
  let app: INestApplication;
  let jwt: JwtService;

  const userA = randomUUID();
  const userB = randomUUID();

  async function seedNotification(
    userId: string,
    options: SeedOptions = {},
  ): Promise<string> {
    const rows = (await db.query(
      `INSERT INTO notifications
         (user_id, type, channel, status, title, content, sent_at, read_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, now()))
       RETURNING id`,
      [
        userId,
        options.type ?? 'AUCTION_ACTIVITY',
        options.channel ?? 'PUSH',
        options.status ?? 'SENT',
        options.title ?? 'Bạn đã bị vượt giá',
        options.content ?? 'Nội dung thông báo',
        options.sentAt ?? null,
        options.readAt ?? null,
        options.createdAt ?? null,
      ],
    )) as unknown as Array<{ id: string }>;
    return rows[0].id;
  }

  async function accessToken(
    userId: string,
    permissions: string[] = ['NOTIFICATION.VIEW'],
  ): Promise<string> {
    return jwt.signAsync({
      sub: userId,
      sid: randomUUID(),
      email: 'user@example.com',
      fullName: 'Test User',
      roles: ['BUYER'],
      permissions,
    });
  }

  async function readAtOf(notificationId: string): Promise<string | null> {
    const rows = (await db.query(
      `SELECT read_at FROM notifications WHERE id = $1`,
      [notificationId],
    )) as unknown as Array<{ read_at: Date | null }>;
    return rows[0]?.read_at ? rows[0].read_at.toISOString() : null;
  }

  beforeAll(async () => {
    // Fail loudly instead of skipping: a green run must mean a real run.
    if (!pgAvailable) {
      throw new Error(
        `NEB-73 history integration cannot run: PostgreSQL reachable=${pgAvailable} (url configured=${
          DB_URL !== undefined
        }). Configure NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) in the repo-root .env, then re-run.`,
      );
    }
    await ensureDatabaseExists(DB_URL!);
    dbSetupDone = true;
    await runMigrationsCommand(DB_URL!);
    db = createNotificationDataSource(DB_URL!);
    await db.initialize();

    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: JWT_SECRET,
          signOptions: { issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
        }),
      ],
      controllers: [NotificationHistoryController],
      providers: [
        NotificationHistoryService,
        JwtAuthGuard,
        PrivilegeGuard,
        { provide: DataSource, useValue: db },
      ],
    }).compile();
    jwt = moduleRef.get(JwtService);

    app = moduleRef.createNestApplication();
    // Mirror the production HTTP pipeline (main.ts).
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close().catch(() => undefined);
    await db?.destroy().catch(() => undefined);
    if (DB_URL && dbSetupDone) {
      await dropTestDatabase(DB_URL).catch(() => undefined);
    }
  });

  it('lists only the caller’s notifications, newest first, with pagination metadata', async () => {
    const older = await seedNotification(userA, {
      createdAt: '2026-11-01T08:00:00.000Z',
      content: 'older notification',
    });
    const newer = await seedNotification(userA, {
      createdAt: '2026-11-02T08:00:00.000Z',
      type: 'PAYMENT',
      channel: 'EMAIL',
      content: 'newer notification',
    });
    await seedNotification(userB, { content: 'another user notification' });

    const token = await accessToken(userA);
    const response = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const data = response.body.data as {
      items: Array<{ id: string; content: string }>;
      pagination: { page: number; limit: number; total: number };
      empty: boolean;
    };
    expect(data.empty).toBe(false);
    expect(data.items.map((item) => item.id)).toEqual([newer, older]);
    expect(data.pagination).toMatchObject({ page: 1, limit: 10, total: 2 });
    for (const item of data.items) {
      expect(item.content).not.toBe('another user notification');
    }
  });

  it('applies type, channel, status, unreadOnly and date-range filters', async () => {
    const reader = randomUUID();
    const match = await seedNotification(reader, {
      type: 'PAYMENT',
      channel: 'EMAIL',
      status: 'SENT',
      createdAt: '2026-11-05T08:00:00.000Z',
    });
    await seedNotification(reader, {
      type: 'AUCTION_ACTIVITY',
      channel: 'EMAIL',
      status: 'SENT',
      createdAt: '2026-11-05T08:00:00.000Z',
    });
    await seedNotification(reader, {
      type: 'PAYMENT',
      channel: 'PUSH',
      status: 'SENT',
      createdAt: '2026-11-05T08:00:00.000Z',
    });
    await seedNotification(reader, {
      type: 'PAYMENT',
      channel: 'EMAIL',
      status: 'FAILED',
      createdAt: '2026-11-05T08:00:00.000Z',
    });
    await seedNotification(reader, {
      type: 'PAYMENT',
      channel: 'EMAIL',
      status: 'SENT',
      createdAt: '2026-10-01T08:00:00.000Z',
    });
    // Read row: excluded by unreadOnly.
    await seedNotification(reader, {
      type: 'PAYMENT',
      channel: 'EMAIL',
      status: 'SENT',
      createdAt: '2026-11-05T08:00:00.000Z',
      readAt: '2026-11-06T08:00:00.000Z',
    });

    const token = await accessToken(reader);
    const response = await request(app.getHttpServer())
      .get('/notifications')
      .query({
        type: 'PAYMENT',
        channel: 'EMAIL',
        status: 'SENT',
        unreadOnly: 'true',
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-11-30T23:59:59.999Z',
      })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const data = response.body.data as {
      items: Array<{ id: string }>;
      pagination: { total: number };
    };
    expect(data.items.map((item) => item.id)).toEqual([match]);
    expect(data.pagination.total).toBe(1);
  });

  it('rejects invalid query parameters with 400 (limit > 100, unknown enum)', async () => {
    const token = await accessToken(userA);
    await request(app.getHttpServer())
      .get('/notifications')
      .query({ limit: 500 })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    const response = await request(app.getHttpServer())
      .get('/notifications')
      .query({ channel: 'SMS' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('returns empty=true with message "No Data" for a user without notifications', async () => {
    const token = await accessToken(randomUUID());
    const response = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data).toMatchObject({
      items: [],
      empty: true,
      message: 'No Data',
    });
  });

  it('counts only the caller’s unread notifications', async () => {
    const counter = randomUUID();
    await seedNotification(counter, {});
    await seedNotification(counter, { readAt: '2026-11-01T00:00:00.000Z' });
    await seedNotification(randomUUID(), {});

    const token = await accessToken(counter);
    const response = await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data).toEqual({ unreadCount: 1 });
  });

  it('marks one notification read (idempotent) and 404s for another user’s id', async () => {
    const marker = randomUUID();
    const mine = await seedNotification(marker, {});
    const theirs = await seedNotification(randomUUID(), {});

    const token = await accessToken(marker);
    const first = await request(app.getHttpServer())
      .post(`/notifications/${mine}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(first.body.data.readAt).not.toBeNull();
    expect(await readAtOf(mine)).not.toBeNull();

    // Idempotent: already read -> 200 with the SAME readAt.
    const second = await request(app.getHttpServer())
      .post(`/notifications/${mine}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(second.body.data.readAt).toBe(first.body.data.readAt);

    // Another user's notification: same 404 as a nonexistent id.
    const foreign = await request(app.getHttpServer())
      .post(`/notifications/${theirs}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(foreign.body.error.code).toBe('NOTIFICATION_NOT_FOUND');
    expect(await readAtOf(theirs)).toBeNull();

    const unknown = await request(app.getHttpServer())
      .post(`/notifications/${randomUUID()}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(unknown.body.error.code).toBe('NOTIFICATION_NOT_FOUND');

    await request(app.getHttpServer())
      .post('/notifications/not-a-uuid/read')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('marks ALL caller notifications read without touching other users', async () => {
    const bulkUser = randomUUID();
    const otherUser = randomUUID();
    await seedNotification(bulkUser, {});
    await seedNotification(bulkUser, {});
    await seedNotification(bulkUser, { readAt: '2026-11-01T00:00:00.000Z' });
    const otherUnread = await seedNotification(otherUser, {});

    const token = await accessToken(bulkUser);
    const response = await request(app.getHttpServer())
      .post('/notifications/read-all')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data).toEqual({ updated: 2 });

    const count = await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(count.body.data).toEqual({ unreadCount: 0 });
    expect(await readAtOf(otherUnread)).toBeNull();
  });

  it('answers 401 without a token and 403 without NOTIFICATION.VIEW', async () => {
    await request(app.getHttpServer()).get('/notifications').expect(401);

    const tokenWithoutPrivilege = await accessToken(userA, ['OTHER.PRIVILEGE']);
    const forbidden = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', `Bearer ${tokenWithoutPrivilege}`)
      .expect(403);
    expect(forbidden.body.error.code).toBe('INSUFFICIENT_PRIVILEGES');

    await request(app.getHttpServer())
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${tokenWithoutPrivilege}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/notifications/read-all')
      .set('Authorization', `Bearer ${tokenWithoutPrivilege}`)
      .expect(403);
  });
});
