import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import {
  isUniqueViolation,
  writeAuctionAudit,
  writeOutbox,
} from '../src/outbox/outbox-writer.util.js';

describe('outbox writer', () => {
  it('should insert an outbox row with PENDING status defaults', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const manager = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
      }),
    } as unknown as EntityManager;

    await writeOutbox(manager, {
      aggregateId: 'a1000000-0000-4000-8000-000000000002',
      eventType: 'BidPlaced',
      eventVersion: 1,
      payload: {
        auctionId: 'a1000000-0000-4000-8000-000000000002',
        bidId: 'b1000000-0000-4000-8000-000000000004',
        bidderId: '10000000-0000-4000-8000-000000000002',
        amount: '14500000',
        placedAt: '2026-11-12T00:00:00.000Z',
        currency: 'VND',
      },
    });

    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toContain('INSERT INTO outbox');
    expect(queries[0].params[0]).toBe('a1000000-0000-4000-8000-000000000002');
    expect(queries[0].params[1]).toBe('BidPlaced');
    expect(queries[0].params[2]).toBe(1);
  });

  it('writes AuctionCreated v1 with skuId in the validated payload', async () => {
    const query = vi.fn();
    const manager = { query } as unknown as EntityManager;
    const payload = {
      auctionId: 'a1000000-0000-4000-8000-000000000002',
      productId: 'b1000000-0000-4000-8000-000000000002',
      skuId: 'c1000000-0000-4000-8000-000000000002',
      sellerId: 'd1000000-0000-4000-8000-000000000002',
      startingPrice: '100.00',
      bidIncrement: '10.00',
      startAt: '2026-11-17T10:00:00.000Z',
      endAt: '2026-11-17T11:00:00.000Z',
      visibility: 'PUBLIC',
    };

    await writeOutbox(manager, {
      aggregateId: payload.auctionId,
      eventType: 'AuctionCreated',
      eventVersion: 1,
      payload,
    });

    const savedPayload = JSON.parse(
      query.mock.calls[0][1][3] as string,
    ) as Record<string, unknown>;
    expect(savedPayload.skuId).toBe(payload.skuId);
  });

  it('rejects AuctionCreated outbox payloads without skuId before writing', async () => {
    const query = vi.fn();
    const manager = { query } as unknown as EntityManager;
    await expect(
      writeOutbox(manager, {
        aggregateId: 'a1000000-0000-4000-8000-000000000002',
        eventType: 'AuctionCreated',
        eventVersion: 1,
        payload: {
          auctionId: 'a1000000-0000-4000-8000-000000000002',
          productId: 'b1000000-0000-4000-8000-000000000002',
          sellerId: 'd1000000-0000-4000-8000-000000000002',
          startingPrice: '100.00',
          bidIncrement: '10.00',
          startAt: '2026-11-17T10:00:00.000Z',
          endAt: '2026-11-17T11:00:00.000Z',
          visibility: 'PUBLIC',
        },
      }),
    ).rejects.toThrow(/skuId/i);
    expect(query).not.toHaveBeenCalled();
  });

  it('should insert an auction audit row', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const manager = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
      }),
    } as unknown as EntityManager;

    await writeAuctionAudit(manager, {
      auctionId: 'a1000000-0000-4000-8000-000000000002',
      actorId: '10000000-0000-4000-8000-000000000002',
      action: 'BID_PLACED',
      details: { amount: '14500000.00' },
    });

    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toContain('INSERT INTO auction_audit');
    expect(queries[0].params[0]).toBe('a1000000-0000-4000-8000-000000000002');
    expect(queries[0].params[2]).toBe('BID_PLACED');
  });

  it('should detect PostgreSQL unique violations', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ driverError: { code: '23505' } })).toBe(true);
    expect(isUniqueViolation(new Error('some other error'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
