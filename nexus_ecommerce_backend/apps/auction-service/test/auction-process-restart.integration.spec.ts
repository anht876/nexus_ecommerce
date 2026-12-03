import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { AddressInfo } from 'node:net';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import {
  AUCTION_MANUAL_DB_NAME,
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
} from '../src/database/database-url.js';
import { createAuctionDataSource } from '../src/database/data-source.js';

dotenv.config();
if (process.env.NODE_ENV === 'production') {
  throw new Error('Auction process restart tests refuse NODE_ENV=production.');
}

const manualUrl = new URL(resolveAuctionDatabaseUrl());
if (
  !['localhost', '127.0.0.1', '::1'].includes(manualUrl.hostname) ||
  manualUrl.pathname.replace(/^\/+/, '') !== AUCTION_MANUAL_DB_NAME
) {
  throw new Error(
    `Auction process restart tests require local ${AUCTION_MANUAL_DB_NAME}.`,
  );
}
const testUrl = new URL(manualUrl);
testUrl.pathname = `/${AUCTION_TEST_DB_NAME}`;
const maintenanceUrl = new URL(manualUrl);
maintenanceUrl.pathname = '/postgres';
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
const serviceEntry = path.join(
  projectRoot,
  'dist',
  'apps',
  'auction-service',
  'main.js',
);

async function reservePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function waitForPort(port: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Auction process exited early with code ${child.exitCode}.`,
      );
    }
    const connected = await new Promise<boolean>((resolve) => {
      const socket = net.createConnection({ host: '127.0.0.1', port });
      socket.setTimeout(250);
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (connected) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Auction process did not open its HTTP port in time.');
}

async function startService(port: number): Promise<ChildProcess> {
  const child = spawn(process.execPath, [serviceEntry], {
    cwd: projectRoot,
    env: {
      ...process.env,
      AUCTION_DATABASE_URL: testUrl.toString(),
      AUCTION_SCHEDULER_INTERVAL_MS: '100',
      AUCTION_SCHEDULER_BATCH_SIZE: '100',
      ENABLE_OUTBOX_RELAY: 'false',
      JWT_SECRET: process.env.JWT_SECRET ?? 'neb70-process-restart-test-secret',
      PORT: String(port),
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  await waitForPort(port, child);
  return child;
}

async function stopService(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await Promise.race([
    exited,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error('Auction process did not stop.')),
        5000,
      ),
    ),
  ]);
}

describe('Auction real process restart regression', () => {
  let db: DataSource;
  const auctionId = randomUUID();
  const processIds = new Set<ChildProcess>();

  beforeAll(async () => {
    const admin = new DataSource({
      type: 'postgres',
      url: maintenanceUrl.toString(),
    });
    await admin.initialize();
    try {
      const exists = await admin.query(
        'SELECT 1 FROM pg_database WHERE datname=$1',
        [AUCTION_TEST_DB_NAME],
      );
      if (!exists.length) {
        await admin.query(`CREATE DATABASE "${AUCTION_TEST_DB_NAME}"`);
      }
    } finally {
      await admin.destroy();
    }
    db = createAuctionDataSource(testUrl.toString());
    await db.initialize();
    await db.runMigrations();
  }, 30_000);

  afterAll(async () => {
    for (const child of processIds) {
      if (child.exitCode === null)
        await stopService(child).catch(() => undefined);
    }
    if (db?.isInitialized) {
      await db.query('DELETE FROM outbox WHERE aggregate_id=$1', [auctionId]);
      await db.query('DELETE FROM auction_settlements WHERE auction_id=$1', [
        auctionId,
      ]);
      await db.query('DELETE FROM auctions WHERE id=$1', [auctionId]);
      await db.destroy();
    }
  }, 30_000);

  it('catches up an auction after killing and restarting the real service process', async () => {
    const winnerId = randomUUID();
    const productId = randomUUID();
    const sellerId = randomUUID();
    const skuId = randomUUID();
    const endAt = new Date(Date.now() + 8000);
    await db.query(
      `INSERT INTO auctions
         (id,product_id,sku_id,seller_id,starting_price,bid_increment,
          start_at,end_at,status)
       VALUES ($1,$2,$3,$4,100,10,$5,$6,'ACTIVE')`,
      [
        auctionId,
        productId,
        skuId,
        sellerId,
        new Date(Date.now() - 60_000),
        endAt,
      ],
    );
    await db.query(
      `INSERT INTO bids (auction_id,bidder_id,amount,placed_at,idempotency_key)
       VALUES ($1,$2,110,$3,$4)`,
      [auctionId, winnerId, new Date(), `restart-${auctionId}`],
    );

    const port = await reservePort();
    const firstProcess = await startService(port);
    processIds.add(firstProcess);
    await stopService(firstProcess);
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, endAt.getTime() - Date.now() + 100)),
    );

    const restartedProcess = await startService(port);
    processIds.add(restartedProcess);
    const deadline = Date.now() + 10_000;
    let status = 'ACTIVE';
    while (Date.now() < deadline && status !== 'SETTLED') {
      const [row] = await db.query('SELECT status FROM auctions WHERE id=$1', [
        auctionId,
      ]);
      status = row.status;
      if (status !== 'SETTLED') {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    expect(status).toBe('SETTLED');

    const [settled] = await db.query(
      `SELECT winner_id, final_price, status FROM auction_settlements
       WHERE auction_id=$1`,
      [auctionId],
    );
    expect(settled).toMatchObject({
      winner_id: winnerId,
      final_price: '110.00',
      status: 'AWAITING_ORDER',
    });
    const events = await db.query(
      `SELECT event_type FROM outbox WHERE aggregate_id=$1
       AND event_type IN ('AuctionEnded','AuctionWon','AuctionSettled')`,
      [auctionId],
    );
    expect(
      events.map((event: { event_type: string }) => event.event_type),
    ).toEqual(['AuctionEnded', 'AuctionWon', 'AuctionSettled']);

    await stopService(restartedProcess);
    const finalProcess = await startService(port);
    processIds.add(finalProcess);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const settlements = await db.query(
      'SELECT id FROM auction_settlements WHERE auction_id=$1',
      [auctionId],
    );
    expect(settlements).toHaveLength(1);
    await stopService(finalProcess);
  }, 45_000);
});
