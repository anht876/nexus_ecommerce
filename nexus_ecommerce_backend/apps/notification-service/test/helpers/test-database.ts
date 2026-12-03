import { randomUUID } from 'node:crypto';
import pg from 'pg';
import type { DataSource } from 'typeorm';
import {
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationTestDatabaseUrl,
} from '../../src/database/database-url.js';
import { createNotificationDataSource } from '../../src/database/data-source.js';
import {
  ensureDatabaseExists,
  runMigrationsCommand,
} from '../../src/database/runner.js';

/**
 * Shared test-database helpers for the NEB-77 integration suites.
 *
 * Same safety contract as the existing NEB-72/75/76 suites: only a LOCAL
 * PostgreSQL and only the dedicated `nexus_test_notification` database may ever
 * be created, migrated, written to or dropped, and a suite that cannot run FAILS
 * loudly instead of skipping (definition of done: 0 skipped).
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function assertSafeTestTarget(url: string): void {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !LOCAL_HOSTS.has(parsed.hostname) ||
    dbName !== NOTIFICATION_TEST_DB_NAME
  ) {
    throw new Error(
      `NEB-77 integration refused: target host "${parsed.hostname}" database "${dbName}" is not the local dedicated test database "${NOTIFICATION_TEST_DB_NAME}".`,
    );
  }
}

export function resolveTestDatabaseUrl(): string | undefined {
  try {
    const url = resolveNotificationTestDatabaseUrl(process.env);
    assertSafeTestTarget(url);
    return url;
  } catch {
    return undefined;
  }
}

async function pingPostgres(url: string): Promise<boolean> {
  let pool: pg.Pool | undefined;
  try {
    const parsed = new URL(url);
    parsed.pathname = '/postgres';
    pool = new pg.Pool({
      connectionString: parsed.toString(),
      connectionTimeoutMillis: 5000,
      max: 1,
    });
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool?.end().catch(() => undefined);
  }
}

export interface TestDatabase {
  url: string;
  dataSource: DataSource;
}

/**
 * Creates (or recreates) the dedicated test database, runs every migration and
 * returns an initialized DataSource. Fails with an actionable message when
 * PostgreSQL is unreachable or not configured.
 */
export async function prepareTestDatabase(
  ticket: string,
): Promise<TestDatabase> {
  const url = resolveTestDatabaseUrl();
  if (!url) {
    throw new Error(
      `${ticket} integration cannot run: NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL) is not configured, or it does not point at a LOCAL postgres. Create the repo-root .env (see .env.all.example); the suite derives ${NOTIFICATION_TEST_DB_NAME} from it and refuses to skip.`,
    );
  }
  if (!(await pingPostgres(url))) {
    throw new Error(
      `${ticket} integration cannot run: PostgreSQL is not reachable with the configured local URL (the account must also be allowed to CREATE/DROP ${NOTIFICATION_TEST_DB_NAME}). Credentials are never logged.`,
    );
  }
  await ensureDatabaseExists(url);
  await runMigrationsCommand(url);
  const dataSource = createNotificationDataSource(url);
  await dataSource.initialize();
  return { url, dataSource };
}

export async function dropTestDatabase(url: string): Promise<void> {
  // Second gate before the only destructive statement in a suite.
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

/** Polls a condition instead of sleeping a fixed time. */
export async function waitFor(
  condition: () => Promise<boolean> | boolean,
  timeoutMs = 15000,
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

/**
 * A real, registry-valid envelope. Payloads of stub events only need their
 * primary id, so `OrderPaid` (a finalized schema) is used where a full payload
 * matters and `NotificationSent` where a stub is enough.
 */
export function testEnvelope(
  overrides: Partial<Record<string, unknown>> & {
    eventType: string;
    producer: string;
    payload: Record<string, unknown>;
  },
): Record<string, unknown> {
  return {
    eventId: randomUUID(),
    eventVersion: 1,
    timestamp: new Date().toISOString(),
    traceId: randomUUID(),
    ...overrides,
  };
}

export const ORDER_PAID_PAYLOAD = {
  orderId: 'ORD-NEB77',
  buyerId: '50000000-0000-4000-8000-000000000001',
  amount: '1500000',
  currency: 'VND',
  paymentMethod: 'STRIPE',
  transactionRef: 'tx-neb77',
  paidAt: '2026-11-07T08:00:00.000Z',
};
