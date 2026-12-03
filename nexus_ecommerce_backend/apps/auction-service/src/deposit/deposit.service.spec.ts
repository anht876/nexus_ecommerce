import { ConflictException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import type { Actor } from '../auction-service.service.js';
import type { EligibilityPort } from '../eligibility/eligibility.port.js';
import { CommerceWalletClient } from './commerce-wallet.client.js';
import { DepositService } from './deposit.service.js';

const actor: Actor = {
  id: '10000000-0000-4000-8000-000000000001',
  permissions: ['AUCTION.BID'],
  roles: ['Buyer'],
};
const auction = {
  id: '30000000-0000-4000-8000-000000000001',
  seller_id: '10000000-0000-4000-8000-000000000002',
  visibility: 'PUBLIC',
  status: 'SCHEDULED',
  deposit_amount: '50000',
  visible_to_caller: true,
};

function setup(query = vi.fn()) {
  const db = { query } as unknown as DataSource;
  const eligibility = {
    assertEligible: vi.fn(async () => undefined),
  } as unknown as EligibilityPort;
  const commerceWallet = {
    holdAuctionDeposit: vi.fn(async () => undefined),
  } as unknown as CommerceWalletClient;
  return {
    service: new DepositService(db, eligibility, commerceWallet),
    query,
    eligibility,
    commerceWallet,
  };
}

describe('DepositService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns the deposit requirement and current-user status', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ ...auction }])
      .mockResolvedValueOnce([]);
    const { service } = setup(query);

    await expect(service.getDeposit(auction.id, actor)).resolves.toEqual({
      auctionId: auction.id,
      requiredAmount: '50000',
      currencyCode: 'VND',
      status: 'NOT_PLACED',
      deposit: null,
    });
  });

  it('holds the configured amount through Commerce and persists the Auction record', async () => {
    const now = new Date('2026-11-23T00:00:00.000Z');
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ ...auction }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          user_id: actor.id,
          auction_id: auction.id,
          amount: '50000',
          idempotency_key: 'deposit-attempt-1',
          created_at: now,
        },
      ]);
    const { service, eligibility, commerceWallet } = setup(query);

    await expect(
      service.placeDeposit(auction.id, actor, 'deposit-attempt-1'),
    ).resolves.toMatchObject({
      auctionId: auction.id,
      requiredAmount: '50000',
      status: 'HELD',
      deposit: { amount: '50000', createdAt: now.toISOString() },
    });
    expect(eligibility.assertEligible).toHaveBeenCalledWith(
      actor.id,
      'AUCTION.BID',
    );
    expect(commerceWallet.holdAuctionDeposit).toHaveBeenCalledWith({
      userId: actor.id,
      auctionId: auction.id,
      amount: '50000',
    });
    expect(query.mock.calls[2][0]).toContain(
      'ON CONFLICT (user_id, auction_id) DO NOTHING',
    );
  });

  it('rejects reusing an idempotency key for another auction', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ ...auction }])
      .mockResolvedValueOnce([
        { auction_id: '40000000-0000-4000-8000-000000000001' },
      ]);
    const { service, commerceWallet } = setup(query);

    await expect(
      service.placeDeposit(auction.id, actor, 'deposit-attempt-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(commerceWallet.holdAuctionDeposit).not.toHaveBeenCalled();
  });
});
