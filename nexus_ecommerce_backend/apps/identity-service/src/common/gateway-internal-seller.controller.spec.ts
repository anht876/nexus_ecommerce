import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  GatewayCommerceSellerCallerGuard,
  GatewayInternalSellerController,
} from './gateway-internal-seller.controller.js';

const sellerId = '10000000-0000-4000-8000-000000000003';

function context(caller: unknown) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: { 'x-authenticated-service': caller } }),
    }),
  } as unknown as ExecutionContext;
}

describe('Identity internal seller profile boundary', () => {
  it.each([undefined, '', 'identity', 'catalog', 'chat'])(
    'blocks non-Commerce caller %s',
    (caller) => {
      expect(() =>
        new GatewayCommerceSellerCallerGuard().canActivate(context(caller)),
      ).toThrow();
    },
  );

  it('accepts only Commerce caller', () => {
    expect(
      new GatewayCommerceSellerCallerGuard().canActivate(context('commerce')),
    ).toBe(true);
  });

  it('returns approved shop data without sensitive fields', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        id: sellerId,
        fullName: 'Demo Seller One',
        shopName: 'Demo Seller One Store',
        deletedAt: null,
        email: 'private@example.test',
      },
    ]);
    const controller = new GatewayInternalSellerController({
      query,
    } as unknown as DataSource);

    const result = await controller.getSellerProfile(sellerId);

    expect(result).toEqual({
      id: sellerId,
      sellerName: 'Demo Seller One',
      shopName: 'Demo Seller One Store',
    });
    expect(JSON.stringify(result)).not.toContain('private@example.test');
  });

  it('returns empty display data for deleted or missing sellers', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: sellerId,
          fullName: 'Deleted Seller',
          shopName: 'Deleted Store',
          deletedAt: new Date(),
        },
      ])
      .mockResolvedValueOnce([]);
    const controller = new GatewayInternalSellerController({
      query,
    } as unknown as DataSource);

    await expect(controller.getSellerProfile(sellerId)).resolves.toEqual({
      id: sellerId,
      sellerName: '',
      shopName: '',
    });
    await expect(controller.getSellerProfile(sellerId)).resolves.toEqual({
      id: sellerId,
      sellerName: '',
      shopName: '',
    });
  });
});
