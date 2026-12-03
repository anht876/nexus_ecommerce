import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { AuctionSchedulerMetricsService } from './auction-scheduler-metrics.service.js';
import { AuctionSchedulerService } from './auction-scheduler.service.js';

const auctionId = '30000000-0000-4000-8000-000000000001';
const winnerId = '10000000-0000-4000-8000-000000000002';
const scheduledAuction = {
  id: auctionId,
  product_id: '20000000-0000-4000-8000-000000000001',
  sku_id: '20000000-0000-4000-8000-000000000002',
  seller_id: '10000000-0000-4000-8000-000000000001',
  scheduled_at: '2026-11-13T10:00:00.000Z',
};

function setup(
  query: ReturnType<typeof vi.fn>,
  configValues: Record<string, string> = {},
) {
  const db = {
    transaction: vi.fn(async (callback: (manager: unknown) => unknown) =>
      callback({ query }),
    ),
  } as unknown as DataSource;
  const config = {
    get: vi.fn((key: string) => configValues[key]),
  } as unknown as ConfigService;
  const metrics = new AuctionSchedulerMetricsService();
  const service = new AuctionSchedulerService(db, config, metrics);
  return { service, db, metrics, config };
}

function queryFor({ withWinner = true } = {}) {
  const writes: Array<{ sql: string; params: unknown[] }> = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("WHERE status='SCHEDULED'")) return [];
    if (sql.includes("WHERE status='ACTIVE'")) return [scheduledAuction];
    if (sql.includes('FROM bids WHERE auction_id')) {
      return withWinner ? [{ bidder_id: winnerId, amount: '115.00' }] : [];
    }
    if (sql.includes("SET status='SETTLED'")) return [{ id: auctionId }];
    if (sql.includes('INSERT INTO auction_settlements'))
      return [{ id: 'settlement-1' }];
    if (sql.includes('FROM auction_settlements')) return [];
    writes.push({ sql, params });
    return [];
  });
  return { query, writes };
}

describe('AuctionSchedulerService settlement', () => {
  it('settles once with the highest bid, tie-break fields, and ordered outbox events', async () => {
    const { query, writes } = queryFor();
    const { service, metrics } = setup(query);
    const processedAt = new Date('2026-11-13T10:00:03.000Z');

    await expect(service.processDueAuctions(processedAt)).resolves.toEqual({
      started: 0,
      ended: 1,
    });
    expect(
      query.mock.calls.find(([sql]) => String(sql).includes('FROM bids'))?.[0],
    ).toContain('ORDER BY amount DESC, placed_at ASC, id ASC');
    expect(
      query.mock.calls.some(([sql]) =>
        String(sql).includes("SET status='SETTLED'"),
      ),
    ).toBe(true);
    const wonWrite = writes.find((write) => write.params[1] === 'AuctionWon');
    expect(wonWrite).toBeDefined();
    const wonPayload = JSON.parse(String(wonWrite?.params[3]));
    expect(wonPayload).toMatchObject({
      auctionId,
      winnerId,
      productId: scheduledAuction.product_id,
      skuId: scheduledAuction.sku_id,
      quantity: 1,
      finalPrice: '115.00',
      currency: 'VND',
    });
    expect(wonWrite?.params[4]).toBe(2);
    expect(
      writes.find((write) => write.params[1] === 'AuctionSettled')?.params[4],
    ).toBe(3);
    expect(metrics.getSnapshot().end).toBe(3);
  });

  it('skips duplicate settlement without publishing duplicate events', async () => {
    const writes: Array<{ sql: string; params: unknown[] }> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes("WHERE status='SCHEDULED'")) return [];
      if (sql.includes("WHERE status='ACTIVE'")) return [scheduledAuction];
      if (sql.includes('FROM bids WHERE auction_id')) {
        return [{ bidder_id: winnerId, amount: '115.00' }];
      }
      if (sql.includes("SET status='SETTLED'")) return [{ id: auctionId }];
      if (sql.includes('INSERT INTO auction_settlements')) return [];
      writes.push({ sql, params });
      return [];
    });
    const { service } = setup(query);

    await service.processDueAuctions(new Date('2026-11-14T10:00:00.000Z'));

    expect(writes.some((write) => write.params[1] === 'AuctionWon')).toBe(
      false,
    );
    expect(writes.some((write) => write.params[1] === 'AuctionFailed')).toBe(
      false,
    );
  });

  it('emits failed and settled events when no valid bid exists', async () => {
    const { query, writes } = queryFor({ withWinner: false });
    const { service } = setup(query);
    await service.processDueAuctions(new Date('2026-11-13T10:00:03.000Z'));
    expect(writes.some((write) => write.params[1] === 'AuctionWon')).toBe(
      false,
    );
    const failed = writes.find((write) => write.params[1] === 'AuctionFailed');
    expect(JSON.parse(String(failed?.params[3]))).toMatchObject({
      auctionId,
      reasonCode: 'NO_VALID_BIDS',
    });
    expect(writes.some((write) => write.params[1] === 'AuctionSettled')).toBe(
      true,
    );
  });

  it('does not emit settlement events when the locked auction changed before update', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("WHERE status='ACTIVE'")) return [scheduledAuction];
      if (sql.includes('FROM bids WHERE auction_id'))
        return [{ bidder_id: winnerId, amount: '115.00' }];
      if (sql.includes("SET status='SETTLED'")) return [];
      return [];
    });
    const { service } = setup(query);
    await expect(
      service.processDueAuctions(new Date('2026-11-13T10:00:03.000Z')),
    ).resolves.toEqual({ started: 0, ended: 0 });
    expect(
      query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO outbox'),
      ),
    ).toBe(false);
  });

  it('times out winners at the exact deadline, including those still awaiting address/order', async () => {
    const timeoutSettlement = {
      id: '40000000-0000-4000-8000-000000000001',
      auction_id: auctionId,
      winner_id: winnerId,
      order_id: null,
      payment_deadline: '2026-11-14T10:00:00.000Z',
    };
    const writes: Array<{ sql: string; params: unknown[] }> = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM auction_settlements')) return [timeoutSettlement];
      if (sql.includes("SET status='PAYMENT_TIMEOUT'"))
        return [{ id: timeoutSettlement.id }];
      writes.push({ sql, params });
      return [];
    });
    const { service } = setup(query);
    await service.processDueAuctions(new Date('2026-11-14T10:00:00.000Z'));
    const timeout = writes.find(
      (write) => write.params[1] === 'AuctionPaymentTimeout',
    );
    expect(timeout).toBeDefined();
    expect(JSON.parse(String(timeout?.params[3]))).toMatchObject({
      orderId: null,
      winnerId,
      penaltyScore: 10,
      paymentDeadline: timeoutSettlement.payment_deadline,
    });
  });

  it('uses the configured scheduler cadence and waits for its active cycle on shutdown', async () => {
    const { service } = setup(vi.fn().mockResolvedValue([]), {
      AUCTION_SCHEDULER_INTERVAL_MS: '2500',
    });
    const interval = vi.spyOn(globalThis, 'setInterval');
    const clear = vi.spyOn(globalThis, 'clearInterval');
    service.onModuleInit();
    await service.onModuleDestroy();
    expect(interval).toHaveBeenCalledWith(expect.any(Function), 2500);
    expect(clear).toHaveBeenCalledWith(interval.mock.results[0].value);
    interval.mockRestore();
    clear.mockRestore();
  });
});
