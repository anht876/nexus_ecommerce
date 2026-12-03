import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { createChatDataSource } from './data-source.js';
import { CHAT_MANUAL_DB_NAME, resolveChatDatabaseUrl } from './database-url.js';

dotenv.config({
  path: path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    '.env',
  ),
});

const ADVISORY_LOCK_ID = 734623008;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function assertSafeOperation(url: string, operation: string): URL {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`chat:${operation} refused: NODE_ENV=production.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('CHAT_DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('CHAT_DATABASE_URL must use postgres:// or postgresql://.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!LOCAL_HOSTS.has(parsed.hostname) || database !== CHAT_MANUAL_DB_NAME) {
    throw new Error(
      `chat:${operation} is restricted to local database ${CHAT_MANUAL_DB_NAME}.`,
    );
  }
  return parsed;
}

async function ensureDatabase(url: string): Promise<void> {
  const parsed = assertSafeOperation(url, 'setup');
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(database)) {
    throw new Error('CHAT_DATABASE_URL contains an invalid database name.');
  }
  const maintenance = new URL(parsed.toString());
  maintenance.pathname = '/postgres';
  maintenance.searchParams.delete('schema');
  const admin = new DataSource({
    type: 'postgres',
    url: maintenance.toString(),
    extra: { max: 1, connectionTimeoutMillis: 7000 },
  });
  await admin.initialize();
  let locked = false;
  try {
    await admin.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    locked = true;
    const rows = (await admin.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [database],
    )) as unknown[];
    if (rows.length === 0) {
      await admin.query(`CREATE DATABASE "${database}"`);
      console.log(`[chat] Created database "${database}".`);
    } else {
      console.log(`[chat] Database "${database}" already exists.`);
    }
  } finally {
    if (locked) {
      await admin
        .query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID])
        .catch(() => undefined);
    }
    await admin.destroy();
  }
}

async function migrate(url: string): Promise<void> {
  assertSafeOperation(url, 'migrate');
  const dataSource = createChatDataSource(url);
  await dataSource.initialize();
  try {
    const migrations = await dataSource.runMigrations();
    if (migrations.length === 0) console.log('[chat] No pending migrations.');
    for (const migration of migrations) {
      console.log(`[chat] Applied migration ${migration.name}.`);
    }
  } finally {
    await dataSource.destroy();
  }
}

async function revert(url: string, confirmed: boolean): Promise<void> {
  assertSafeOperation(url, 'rollback');
  if (!confirmed) {
    throw new Error('Pass --confirm to revert the last Chat migration.');
  }
  const dataSource = createChatDataSource(url);
  await dataSource.initialize();
  try {
    await dataSource.undoLastMigration();
    console.log('[chat] Reverted the last migration.');
  } finally {
    await dataSource.destroy();
  }
}

async function main(args: string[]): Promise<void> {
  const command = args[0];
  const url = resolveChatDatabaseUrl();
  if (command === 'setup') {
    await ensureDatabase(url);
    await migrate(url);
    return;
  }
  if (command === 'run') {
    await migrate(url);
    return;
  }
  if (command === 'revert') {
    await revert(url, args.includes('--confirm'));
    return;
  }
  throw new Error(
    'Usage: chat:setup | chat:migrate | chat:rollback -- --confirm',
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`[chat] ${(error as Error).message}`);
    process.exitCode = 1;
  });
}
