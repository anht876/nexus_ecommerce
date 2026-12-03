import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { describe, expect, it, vi, afterEach } from 'vitest';
import type { DataSource } from 'typeorm';
import type { ConfigService } from '@nestjs/config';
import {
  AuctionServiceService,
  type Actor,
} from './auction-service.service.js';

const seller: Actor = {
  id: '10000000-0000-4000-8000-000000000001',
  permissions: ['AUCTION.CREATE', 'AUCTION.UPDATE', 'AUCTION.CANCEL'],
  roles: ['Seller'],
};
const productId = '20000000-0000-4000-8000-000000000001';
const auctionId = '30000000-0000-4000-8000-000000000001';
const valid = {
  productId,
  skuId: '20000000-0000-4000-8000-000000000002',
  startingPrice: '100.00',
  bidIncrement: '10.00',
  startAt: new Date(Date.now() + 3_600_000).toISOString(),
  endAt: new Date(Date.now() + 7_200_000).toISOString(),
};

function setup(
  query = vi.fn(),
  transaction = vi.fn(),
  flags: Record<string, string> = {},
  eligibility = { assertEligible: vi.fn(async () => undefined) },
) {
  const db = { query, transaction } as unknown as DataSource;
  const configValues: Record<string, string> = {
    CATALOG_BASE_URL: 'http://catalog.test',
    AUCTION_DEPOSIT_RATE: '0.05',
    AUCTION_DEPOSIT_MIN_AMOUNT: '1000',
    AUCTION_DEPOSIT_MAX_AMOUNT: '1000000',
    ...flags,
  };
  const config = {
    get: vi.fn((key: string) => configValues[key]),
    getOrThrow: vi.fn((key: string) => {
      const value = configValues[key];
      if (value === undefined) {
        throw new Error(`Missing configuration: ${key}`);
      }
      return value;
    }),
  } as unknown as ConfigService;
  const service = new AuctionServiceService(db, config, eligibility);
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          id: productId,
          skus: [{ id: valid.skuId, is_active: true }],
        },
        meta: {},
        error: null,
      }),
    }),
  );
  return { service, db, config, query, transaction, eligibility };
}
afterEach(() => vi.unstubAllGlobals());

describe('AuctionServiceService NEB-64 rules', () => {
  it('validates the product through the Catalog API v1 envelope', async () => {
    const { service } = setup();
    await service.create(seller, valid);
    expect(fetch).toHaveBeenCalledWith(
      `http://catalog.test/api/v1/products/${productId}`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('creates an auction and writes skuId into the AuctionCreated outbox payload', async () => {
    const outboxRows: Array<{ eventType: string; payload: string }> = [];
    const manager = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        if (sql.includes('SELECT count(*)')) return [{ n: 0 }];
        if (sql.includes('INSERT INTO auctions'))
          return [
            {
              id: auctionId,
              product_id: productId,
              sku_id: valid.skuId,
              visibility: 'PUBLIC',
            },
          ];
        if (sql.includes('INSERT INTO outbox')) {
          outboxRows.push({
            eventType: String(params[1]),
            payload: String(params[3]),
          });
        }
        return [];
      }),
    };
    const transaction = vi.fn(
      async (callback: (m: typeof manager) => unknown) => callback(manager),
    );
    const { service } = setup(vi.fn(), transaction as never);

    await service.create(seller, valid);

    const created = outboxRows.find(
      (row) => row.eventType === 'AuctionCreated',
    );
    expect(JSON.parse(created!.payload)).toMatchObject({
      auctionId,
      productId,
      skuId: valid.skuId,
      sellerId: seller.id,
    });
  });

  it('maps only the active-auction SKU unique index violation to a clear conflict', async () => {
    const duplicateSkuError = {
      driverError: {
        code: '23505',
        constraint: 'idx_auctions_active_product_sku',
      },
    };
    const transaction = vi.fn().mockRejectedValue(duplicateSkuError);
    const { service } = setup(vi.fn(), transaction as never);

    await expect(service.create(seller, valid)).rejects.toMatchObject({
      status: 409,
      response: {
        message: 'SKU này đã có phiên đấu giá đang diễn ra hoặc đã lên lịch.',
      },
    });
  });

  it('does not duplicate the API v1 prefix when configured in the Catalog base URL', async () => {
    const { service } = setup(vi.fn(), vi.fn(), {
      CATALOG_BASE_URL: 'http://catalog.test/api/v1/',
    });
    await service.create(seller, valid);
    expect(fetch).toHaveBeenCalledWith(
      `http://catalog.test/api/v1/products/${productId}`,
      expect.any(Object),
    );
  });

  it('rejects disabled auction feature before contacting Catalog', async () => {
    const { service } = setup(vi.fn(), vi.fn(), {
      FEATURE_AUCTION_ENABLED: 'false',
    });
    await expect(service.create(seller, valid)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects missing product and propagates Catalog unavailability safely', async () => {
    const { service } = setup();
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 404,
    } as Response);
    await expect(service.create(seller, valid)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    await expect(service.create(seller, valid)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('rejects invalid duration and money without opening a database transaction', async () => {
    const { service, transaction } = setup();
    await expect(
      service.create(seller, { ...valid, endAt: valid.startAt }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(seller, { ...valid, startingPrice: '1.001' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects creation when the seller active-auction limit is reached', async () => {
    const manager = { query: vi.fn().mockResolvedValue([{ n: 5 }]) };
    const transaction = vi.fn(async (fn: (m: typeof manager) => unknown) =>
      fn(manager),
    );
    const { service } = setup(vi.fn(), transaction as never);
    await expect(service.create(seller, valid)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('hides restricted auctions from non-invited callers and returns them to invitees', async () => {
    const row = {
      id: auctionId,
      seller_id: seller.id,
      visibility: 'RESTRICTED',
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{ '?column?': 1 }]);
    const { service } = setup(query);
    await expect(
      service.get(auctionId, {
        ...seller,
        id: '10000000-0000-4000-8000-000000000002',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.get(auctionId, {
        ...seller,
        id: '10000000-0000-4000-8000-000000000003',
      }),
    ).resolves.toEqual(row);
  });

  it('allows a guest to view a public auction and hides a restricted auction from guests', async () => {
    const publicRow = {
      id: auctionId,
      seller_id: seller.id,
      highest_bidder_id: '60000000-0000-4000-8000-000000000001',
      visibility: 'PUBLIC',
    };
    const restrictedRow = {
      id: auctionId,
      seller_id: seller.id,
      visibility: 'RESTRICTED',
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce([publicRow])
      .mockResolvedValueOnce([restrictedRow]);
    const { service } = setup(query);

    const guestAuction = await service.get(auctionId, undefined);
    expect(guestAuction).toMatchObject({
      id: auctionId,
      visibility: 'PUBLIC',
    });
    expect(guestAuction).not.toHaveProperty('highest_bidder_id');
    await expect(service.get(auctionId, undefined)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns public bid history to guests without bidder identifiers', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        { id: auctionId, seller_id: seller.id, visibility: 'PUBLIC' },
      ])
      .mockResolvedValueOnce([
        {
          id: '50000000-0000-4000-8000-000000000001',
          auction_id: auctionId,
          bidder_id: '60000000-0000-4000-8000-000000000001',
          amount: '120.00',
          placed_at: new Date('2026-11-16T10:00:00.000Z'),
        },
      ]);
    const { service } = setup(query);

    const result = await service.listBids(auctionId, undefined);
    expect(result).toMatchObject({
      data: [
        {
          id: '50000000-0000-4000-8000-000000000001',
          auctionId,
          amount: '120.00',
          placedAt: '2026-11-16T10:00:00.000Z',
        },
      ],
    });
    expect(result.data[0]).not.toHaveProperty('bidderId');
  });

  it('allows cancellation only for owner before start and rejects other owners', async () => {
    const row = { id: auctionId, seller_id: 'other', status: 'SCHEDULED' };
    const manager = { query: vi.fn().mockResolvedValueOnce([row]) };
    const transaction = vi.fn(async (fn: (m: typeof manager) => unknown) =>
      fn(manager),
    );
    const { service } = setup(vi.fn(), transaction as never);
    await expect(service.cancel(auctionId, seller)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects seller cancellation after auction becomes active', async () => {
    const manager = {
      query: vi
        .fn()
        .mockResolvedValueOnce([
          { id: auctionId, seller_id: seller.id, status: 'ACTIVE' },
        ]),
    };
    const transaction = vi.fn(async (fn: (m: typeof manager) => unknown) =>
      fn(manager),
    );
    const { service } = setup(vi.fn(), transaction as never);
    await expect(service.cancel(auctionId, seller)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
