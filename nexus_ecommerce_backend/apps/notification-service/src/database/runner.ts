import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { createNotificationDataSource } from './data-source.js';
import {
  NOTIFICATION_MANUAL_DB_NAME,
  resolveNotificationDatabaseUrl,
} from './database-url.js';

// Load the monorepo root .env (never overrides variables already set).
// Compiled layout: dist-tools/notification/database/runner.js -> root = ../../..
dotenv.config({
  path: path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    '.env',
  ),
});

/**
 * Migration runner for the notification-service database (NEB-71).
 * Compiled by tsconfig.migrations.json and invoked via npm scripts:
 *   notification:setup    -> create the database if missing + run migrations
 *   notification:migrate  -> run pending migrations
 *   notification:rollback -> revert the last migration (guarded, --confirm)
 */

const ADVISORY_LOCK_ID = 734623001; // unique per service, do not reuse
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export interface DestructiveGuardInput {
  readonly nodeEnv?: string | undefined;
  readonly databaseUrl: string;
  readonly confirmed: boolean;
}

function parseDatabaseUrl(databaseUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('NOTIFICATION database URL is not a valid URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      'NOTIFICATION database URL must use the postgres protocol.',
    );
  }
  return parsed;
}

/**
 * Refuses runner commands (setup, migrate, rollback) unless they target the
 * local notification-service database (nexus_manual_notification on a local
 * host) outside production, and (for rollback) unless the operator passes the
 * confirmation flag.
 */
export function assertLocalDevelopmentOperation(
  input: DestructiveGuardInput,
  operation: 'rollback' | 'setup' | 'migrate',
): void {
  if (input.nodeEnv === 'production') {
    throw new Error(
      `notification:${operation} refused: NODE_ENV=production. This script must never run against production.`,
    );
  }
  const parsed = parseDatabaseUrl(input.databaseUrl);
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `notification:${operation} refused: database host "${parsed.hostname}" is not local. Only local databases are allowed.`,
    );
  }
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (dbName !== NOTIFICATION_MANUAL_DB_NAME) {
    throw new Error(
      `notification:${operation} refused: database "${dbName}" is not "${NOTIFICATION_MANUAL_DB_NAME}". Only the local notification database is allowed.`,
    );
  }
  if (operation === 'rollback' && !input.confirmed) {
    throw new Error(
      'notification:rollback refused: pass the confirmation flag, e.g. `npm run notification:rollback -- --confirm`.',
    );
  }
}

/** Creates the target database when missing, serialized by an advisory lock. */
export async function ensureDatabaseExists(databaseUrl: string): Promise<void> {
  const parsed = parseDatabaseUrl(databaseUrl);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!dbName || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(dbName)) {
    throw new Error(
      'NOTIFICATION database URL must include a valid database name.',
    );
  }

  const maintenanceUrl = new URL(parsed.toString());
  maintenanceUrl.pathname = '/postgres';
  maintenanceUrl.searchParams.delete('schema');

  const adminPool = new pg.Pool({
    connectionString: maintenanceUrl.toString(),
    connectionTimeoutMillis: 7000,
    max: 1,
  });
  let lockAcquired = false;
  try {
    await adminPool.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    lockAcquired = true;
    const existing = await adminPool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbName],
    );
    if (existing.rowCount === 0) {
      console.log(`[notification] Creating database "${dbName}"...`);
      try {
        await adminPool.query(`CREATE DATABASE "${dbName}"`);
      } catch (error) {
        if ((error as { code?: string }).code !== '42P04') throw error;
      }
    } else {
      console.log(`[notification] Database "${dbName}" already exists.`);
    }
  } finally {
    if (lockAcquired) {
      await adminPool
        .query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID])
        .catch(() => undefined);
    }
    await adminPool.end().catch(() => undefined);
  }
}

/** Runs all pending migrations against the given database URL. */
export async function runMigrationsCommand(databaseUrl: string): Promise<void> {
  const dataSource = createNotificationDataSource(databaseUrl);
  await dataSource.initialize();
  try {
    const executed = await dataSource.runMigrations();
    if (executed.length === 0) {
      console.log('[notification] No pending migrations.');
      return;
    }
    for (const migration of executed) {
      console.log(`[notification] Applied migration ${migration.name}.`);
    }
  } finally {
    await dataSource.destroy();
  }
}

/** Reverts the last applied migration against the given database URL. */
export async function revertLastMigrationCommand(
  databaseUrl: string,
): Promise<void> {
  const dataSource = createNotificationDataSource(databaseUrl);
  await dataSource.initialize();
  try {
    await dataSource.undoLastMigration();
    console.log('[notification] Reverted the last migration.');
  } finally {
    await dataSource.destroy();
  }
}

async function main(argv: readonly string[]): Promise<void> {
  const command = argv[0];
  const confirmed = argv.includes('--confirm');
  const databaseUrl = resolveNotificationDatabaseUrl(process.env);

  switch (command) {
    case 'setup':
      assertLocalDevelopmentOperation(
        { nodeEnv: process.env.NODE_ENV, databaseUrl, confirmed: true },
        'setup',
      );
      await ensureDatabaseExists(databaseUrl);
      await runMigrationsCommand(databaseUrl);
      break;
    case 'run':
      assertLocalDevelopmentOperation(
        { nodeEnv: process.env.NODE_ENV, databaseUrl, confirmed: true },
        'migrate',
      );
      await runMigrationsCommand(databaseUrl);
      break;
    case 'revert':
      assertLocalDevelopmentOperation(
        { nodeEnv: process.env.NODE_ENV, databaseUrl, confirmed },
        'rollback',
      );
      await revertLastMigrationCommand(databaseUrl);
      break;
    default:
      throw new Error(
        `Unknown command "${command ?? ''}". Usage: runner.js <setup|run|revert> [--confirm]`,
      );
  }
}

const invokedDirectly =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(
      `[notification] ${(error as Error)?.message ?? String(error)}`,
    );
    process.exitCode = 1;
  });
}
