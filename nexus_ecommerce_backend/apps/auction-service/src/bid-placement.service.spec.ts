import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AuctionServiceService,
  type Actor,
} from './auction-service.service.js';
import type { EligibilityPort } from './eligibility/eligibility.port.js';

const auctionId = '30000000-0000-4000-8000-000000000001';
const bidder: Actor = {
  id: '10000000-0000-4000-8000-000000000002',
  permissions: ['AUCTION.BID', 'AUCTION.VIEW'],
  roles: ['Buyer'],
};
const activeAuction = {
  id: auctionId,
  seller_id: '10000000-0000-4000-8000-000000000001',
  status: 'ACTIVE',
  visibility: 'PUBLIC',
  starting_price: '100.00',
  current_highest_bid: null,
  highest_bidder_id: null,
  bid_increment: '10.00',
  end_at: new Date(Date.now() + 60_000),
  version: 1,
  is_invited: false,
};
const placedAt = new Date('2026-11-13T10:00:00.000Z');
const placedBid = {
  id: '40000000-0000-4000-8000-000000000001',
  auction_id: auctionId,
  bidder_id: bidder.id,
  amount: '115.00',
  placed_at: placedAt,
};

function setup(
  options: {
    rootQuery?: ReturnType<typeof vi.fn>;
    managerQuery?: ReturnType<typeof vi.fn>;
    eligibility?: EligibilityPort;
    configValues?: Record<string, string>;
  } = {},
) {
  const rootQuery = options.rootQuery ?? vi.fn().mockResolvedValue([]);
  const managerQuery = options.managerQuery ?? vi.fn();
  const transaction = vi.fn(async (callback: (manager: unknown) => unknown) =>
    callback({ query: managerQuery }),
  );
  const db = { query: rootQuery, transaction } as unknown as DataSource;
  const config = {
    get: vi.fn((key: string) => options.configValues?.[key]),
  } as unknown as ConfigService;
  const eligibility =
    options.eligibility ??
    ({
      assertEligible: vi.fn().mockResolvedValue(undefined),
    } satisfies EligibilityPort);
  const service = new AuctionServiceService(db, config, eligibility);
  return { service, rootQuery, managerQuery, transaction, eligibility };
}

function successfulManagerQuery() {
  return vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([activeAuction])
    .mockResolvedValueOnce([{ version: 2 }])
    .mockResolvedValueOnce([placedBid])
    .mockResolvedValueOnce([]);
}

describe('AuctionServiceService NEB-66 bid placement', () => {
  afterEach(() => vi.restoreAllMocks());

  it('checks AUCTION.BID and eligibility before opening a transaction', async () => {
    const noPrivilege = { ...bidder, permissions: [] };
    const { service, rootQuery, transaction } = setup();
    await expect(
      service.placeBid(auctionId, noPrivilege, '115', 'key-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rootQuery).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();

    const eligibility = {
      assertEligible: vi
        .fn()
        .mockRejectedValue(new ForbiddenException('Reputation too low.')),
    };
    const gated = setup({ eligibility });
    await expect(
      gated.service.placeBid(auctionId, bidder, '115', 'key-2'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(eligibility.assertEligible).toHaveBeenCalledWith(
      bidder.id,
      'AUCTION.BID',
    );
    expect(gated.transaction).not.toHaveBeenCalled();
  });

  it('rejects missing keys, malformed amounts, and zero bids', async () => {
    const { service, rootQuery } = setup();
    await expect(
      service.placeBid(auctionId, bidder, '115', ''),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.placeBid(auctionId, bidder, '1.001', 'key-3'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.placeBid(auctionId, bidder, '0', 'key-4'),
    ).rejects.toMatchObject({ status: 400 });
    expect(rootQuery).not.toHaveBeenCalled();
  });

  it('persists a bid and writes BidPlaced through the same transaction', async () => {
    const managerQuery = successfulManagerQuery();
    const { service, transaction, eligibility } = setup({ managerQuery });
    const result = await service.placeBid(auctionId, bidder, '115', 'key-5');

    expect(result).toEqual({
      id: placedBid.id,
      auctionId,
      bidderId: bidder.id,
      amount: '115.00',
      placedAt: placedAt.toISOString(),
    });
    expect(transaction).toHaveBeenCalledOnce();
    expect(eligibility.assertEligible).toHaveBeenCalledWith(
      bidder.id,
      'AUCTION.BID',
    );
    expect(managerQuery.mock.calls[2][0]).toContain('version=version+1');
    expect(managerQuery.mock.calls[2][0]).toContain(
      'WHERE id=$1 AND version=$2',
    );
    expect(managerQuery.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(managerQuery.mock.calls[3][0]).toContain('INSERT INTO bids');
    const outboxCall = managerQuery.mock.calls[4];
    expect(outboxCall[0]).toContain('INSERT INTO outbox');
    const payload = JSON.parse(outboxCall[1][3] as string) as {
      currency: string;
      amount: string;
      bidderId: string;
    };
    expect(payload).toMatchObject({
      currency: 'VND',
      amount: '115.00',
      bidderId: bidder.id,
    });
    const updateParams = managerQuery.mock.calls[2][1] as unknown[];
    expect(updateParams.slice(4)).toEqual([true, 10, 5, 5]);
    expect(managerQuery.mock.calls[2][0]).toContain(
      'extension_count=extension_count+CASE',
    );
  });

  it('writes Outbid when another bidder takes the lead and skips it for a self-raise', async () => {
    const leadingAuction = {
      ...activeAuction,
      current_highest_bid: '120.00',
      highest_bidder_id: '10000000-0000-4000-8000-000000000009',
    };
    const managerQuery = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([leadingAuction])
      .mockResolvedValueOnce([{ version: 3 }])
      .mockResolvedValueOnce([{ ...placedBid, amount: '130.00' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const { service } = setup({ managerQuery });
    await service.placeBid(auctionId, bidder, '130', 'key-outbid');
    expect(managerQuery).toHaveBeenCalledTimes(6);
    expect(managerQuery.mock.calls[5][0]).toContain('INSERT INTO outbox');
    expect(
      JSON.parse(managerQuery.mock.calls[5][1][3] as string),
    ).toMatchObject({
      auctionId,
      previousBidderId: leadingAuction.highest_bidder_id,
      previousBidAmount: '120.00',
      newBidAmount: '130.00',
      currency: 'VND',
    });

    const selfRaiseAuction = {
      ...leadingAuction,
      highest_bidder_id: bidder.id,
    };
    const selfRaiseQuery = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([selfRaiseAuction])
      .mockResolvedValueOnce([{ version: 3 }])
      .mockResolvedValueOnce([placedBid])
      .mockResolvedValueOnce([]);
    await setup({ managerQuery: selfRaiseQuery }).service.placeBid(
      auctionId,
      bidder,
      '130',
      'key-self-raise',
    );
    expect(selfRaiseQuery).toHaveBeenCalledTimes(5);
  });

  it('can disable anti-sniping and configure the extension cap', async () => {
    const managerQuery = successfulManagerQuery();
    const { service } = setup({
      managerQuery,
      configValues: {
        ANTI_SNIPING_ENABLED: 'false',
        ANTI_SNIPING_EXTENSION_MINUTES: '3',
        ANTI_SNIPING_MAX_EXTENSIONS: '0',
      },
    });
    await service.placeBid(auctionId, bidder, '115', 'key-no-extension');
    expect((managerQuery.mock.calls[2][1] as unknown[]).slice(4)).toEqual([
      false,
      0,
      3,
      3,
    ]);
  });

  it('rejects seller self-bids and hidden restricted auctions', async () => {
    const selfBid = setup({
      managerQuery: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ ...activeAuction, seller_id: bidder.id }]),
    });
    await expect(
      selfBid.service.placeBid(auctionId, bidder, '115', 'key-6'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const hidden = setup({
      managerQuery: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { ...activeAuction, visibility: 'RESTRICTED', is_invited: false },
        ]),
    });
    await expect(
      hidden.service.placeBid(auctionId, bidder, '115', 'key-7'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects inactive, ended, and below-minimum bids', async () => {
    const inactive = setup({
      managerQuery: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ ...activeAuction, status: 'SCHEDULED' }]),
    });
    await expect(
      inactive.service.placeBid(auctionId, bidder, '115', 'key-8'),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const ended = setup({
      managerQuery: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { ...activeAuction, end_at: new Date(Date.now() - 1) },
        ]),
    });
    await expect(
      ended.service.placeBid(auctionId, bidder, '115', 'key-9'),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    const belowMinimum = setup({
      managerQuery: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { ...activeAuction, current_highest_bid: '120.00' },
        ]),
    });
    await expect(
      belowMinimum.service.placeBid(auctionId, bidder, '129.99', 'key-10'),
    ).rejects.toMatchObject({
      status: 422,
      response: expect.objectContaining({ minimumBid: '130.00' }),
    });
  });

  it('replays the stored result for the same key and rejects a changed payload', async () => {
    const existing = setup({
      rootQuery: vi.fn().mockResolvedValue([placedBid]),
    });
    await expect(
      existing.service.placeBid(auctionId, bidder, '115.00', 'key-11'),
    ).resolves.toEqual({
      id: placedBid.id,
      auctionId,
      bidderId: bidder.id,
      amount: '115.00',
      placedAt: placedAt.toISOString(),
    });
    expect(existing.transaction).not.toHaveBeenCalled();

    await expect(
      existing.service.placeBid(auctionId, bidder, '116.00', 'key-11'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('retries optimistic version conflicts and returns 409 after the retry limit', async () => {
    const managerQuery = vi.fn();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      managerQuery
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([activeAuction])
        .mockResolvedValueOnce([]);
    }
    const { service, transaction } = setup({ managerQuery });
    await expect(
      service.placeBid(auctionId, bidder, '115', 'key-12'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('returns paginated bid history in newest-first order', async () => {
    const history = [placedBid];
    const rootQuery = vi
      .fn()
      .mockResolvedValueOnce([
        { id: auctionId, seller_id: 'seller', visibility: 'PUBLIC' },
      ])
      .mockResolvedValueOnce(history);
    const { service } = setup({ rootQuery });
    await expect(
      service.listBids(auctionId, bidder, { page: '2', limit: '10' }),
    ).resolves.toMatchObject({
      page: 2,
      limit: 10,
      data: [{ id: placedBid.id }],
    });
    expect(rootQuery.mock.calls[1][0]).toContain(
      'ORDER BY placed_at DESC, id DESC',
    );
    await expect(
      service.listBids(auctionId, bidder, { limit: '101' }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
