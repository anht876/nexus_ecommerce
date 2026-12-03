import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { createAuctionDataSource } from './data-source.js';
import {
  AUCTION_MANUAL_DB_NAME,
  resolveAuctionDatabaseUrl,
} from './database-url.js';

dotenv.config({
  path: path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    '.env',
  ),
});
const localHosts = new Set(['localhost', '127.0.0.1', '::1']);

export function assertSafeAuctionOperation(
  url: string,
  operation: string,
  env = process.env,
): void {
  if (env.NODE_ENV === 'production')
    throw new Error(`auction:${operation} refused: NODE_ENV=production.`);
  const parsed = new URL(url);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!localHosts.has(parsed.hostname) || database !== AUCTION_MANUAL_DB_NAME) {
    throw new Error(
      `auction:${operation} is restricted to local database ${AUCTION_MANUAL_DB_NAME}.`,
    );
  }
}

async function ensureDatabase(url: string): Promise<void> {
  const parsed = new URL(url);
  const name = decodeURIComponent(parsed.pathname.slice(1));
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  const admin = new DataSource({
    type: 'postgres',
    url: maintenance.toString(),
  });
  await admin.initialize();
  try {
    const exists = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [name],
    );
    if (exists.length === 0) await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.destroy();
  }
}

async function migrate(url: string): Promise<void> {
  const source = createAuctionDataSource(url);
  await source.initialize();
  try {
    const applied = await source.runMigrations();
    for (const migration of applied)
      console.log(`[auction] Applied ${migration.name}.`);
    if (applied.length === 0) console.log('[auction] No pending migrations.');
  } finally {
    await source.destroy();
  }
}

async function main(args: string[]): Promise<void> {
  const command = args[0];
  const url = resolveAuctionDatabaseUrl();
  assertSafeAuctionOperation(url, command ?? 'unknown');
  if (command === 'setup') await ensureDatabase(url);
  if (command === 'setup' || command === 'run') return migrate(url);
  if (command === 'revert') {
    if (!args.includes('--confirm'))
      throw new Error('Pass --confirm to revert the last Auction migration.');
    const source = createAuctionDataSource(url);
    await source.initialize();
    try {
      await source.undoLastMigration();
      console.log('[auction] Reverted the last migration.');
    } finally {
      await source.destroy();
    }
    return;
  }
  throw new Error('Usage: runner.js <setup|run|revert --confirm>');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`[auction] ${(error as Error).message}`);
    process.exitCode = 1;
  });
}
