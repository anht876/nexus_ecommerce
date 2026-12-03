import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { AuctionEligibilityService } from './eligibility.service.js';

const userId = '10000000-0000-4000-8000-000000000001';
const active = {
  account_status: 'ACTIVE',
  reputation_score: '50',
  enforcement_enabled: true,
  min_reputation_to_bid: '40',
  min_reputation_to_sell: '50',
};

function setup(
  query: ReturnType<typeof vi.fn>,
  identityBaseUrl = 'http://identity.test',
) {
  const db = { query } as unknown as DataSource;
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'GATEWAY_INTERNAL_SECRET') return 'a'.repeat(40);
      if (key === 'IDENTITY_BASE_URL') return identityBaseUrl;
      return undefined;
    }),
  } as unknown as ConfigService;
  return { service: new AuctionEligibilityService(db, config), db, config };
}

afterEach(() => vi.unstubAllGlobals());

describe('AuctionEligibilityService', () => {
  it('allows an active user who meets the seller threshold', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([active])
      .mockResolvedValueOnce([]);
    const { service } = setup(query);
    await expect(
      service.assertEligible(userId, 'AUCTION.CREATE'),
    ).resolves.toBeUndefined();
  });

  it('returns ACCOUNT_NOT_ACTIVE for suspended accounts', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ ...active, account_status: 'SUSPENDED' }]);
    const { service } = setup(query);
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'ACCOUNT_NOT_ACTIVE' }),
    });
  });

  it('returns MINIMUM_REPUTATION_NOT_MET below the action threshold', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ ...active, reputation_score: '39' }])
      .mockResolvedValueOnce([]);
    const { service } = setup(query);
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'MINIMUM_REPUTATION_NOT_MET' }),
    });
  });

  it('returns ACTIVE_REPUTATION_PENALTY for a matching active restriction', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([active])
      .mockResolvedValueOnce([{ penalty_id: 'penalty' }]);
    const { service } = setup(query);
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'ACTIVE_REPUTATION_PENALTY' }),
    });
  });

  it('still requires an active account but skips reputation and penalty rules when enforcement is off', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        { ...active, reputation_score: '0', enforcement_enabled: false },
      ]);
    const { service } = setup(query);
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the projection is missing and Identity is unavailable', async () => {
    const query = vi.fn().mockResolvedValueOnce([]);
    const { service } = setup(query);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('bootstraps a missing projection from Identity and then checks it locally', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...active }])
      .mockResolvedValueOnce([]);
    const { service } = setup(query);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            userId,
            score: 50,
            trustLevel: 'STANDARD',
            enforcementEnabled: true,
            policyThresholds: {
              minReputationToBid: 40,
              minReputationToSell: 50,
            },
            eligibleActions: {
              'AUCTION.BID': {
                eligible: true,
                reason: null,
                restrictions: [],
              },
              'AUCTION.CREATE': {
                eligible: true,
                reason: null,
                restrictions: [],
              },
            },
          },
          meta: {},
          error: null,
        }),
      }),
    );
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(
      `http://identity.test/api/v1/internal/service-auth/users/${userId}/reputation/privileges`,
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-authenticated-service': 'auction',
        }),
      }),
    );
  });

  it('does not duplicate the API v1 prefix when configured in the Identity base URL', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...active }])
      .mockResolvedValueOnce([]);
    const { service } = setup(query, 'http://identity.test/api/v1/');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            userId,
            score: 50,
            trustLevel: 'STANDARD',
            enforcementEnabled: true,
            policyThresholds: {
              minReputationToBid: 40,
              minReputationToSell: 50,
            },
            eligibleActions: {},
          },
          meta: {},
          error: null,
        }),
      }),
    );
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(
      `http://identity.test/api/v1/internal/service-auth/users/${userId}/reputation/privileges`,
      expect.any(Object),
    );
  });

  it('rejects identity not-found responses with a clear reason', async () => {
    const query = vi.fn().mockResolvedValueOnce([]);
    const { service } = setup(query);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 }),
    );
    await expect(
      service.assertEligible(userId, 'AUCTION.BID'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'USER_NOT_FOUND' }),
    });
  });
});
