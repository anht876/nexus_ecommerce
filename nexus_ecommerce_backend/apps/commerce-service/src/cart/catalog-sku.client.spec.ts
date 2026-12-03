import { BadRequestException, BadGatewayException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogSkuClient } from './catalog-sku.client.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeClient(
  options: {
    withSellerToken?: boolean;
    gatewayKey?: 'GATEWAY_BASE_URL' | 'API_GATEWAY_URL';
  } = {},
): CatalogSkuClient {
  const config = {
    get: (key: string) => {
      if (key === 'CATALOG_API_URL') return 'http://catalog.test/';
      if (key === (options.gatewayKey ?? 'GATEWAY_BASE_URL'))
        return 'http://gateway.test/';
      if (key === 'CATALOG_API_TIMEOUT_MS') return '1000';
      if (key === 'SERVICE_TOKEN_COMMERCE' && options.withSellerToken)
        return 'x'.repeat(48);
      return undefined;
    },
  } as ConfigService;
  return new CatalogSkuClient(config);
}

describe('CatalogSkuClient', () => {
  it('returns a validated active VND SKU snapshot', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          skuId: 'sku-1',
          status: 'ACTIVE',
          unitPriceAmount: '9007199254740993',
          currencyCode: 'VND',
          productSnapshot: { name: 'Item' },
          availableStock: 4,
        },
      }),
    }));
    vi.stubGlobal('fetch', fetch);

    const result = await makeClient().getActiveSku('sku-1');

    expect(result.unitPriceAmount).toBe('9007199254740993');
    expect(result.availableStock).toBe(4);
    expect(fetch).toHaveBeenCalledWith(
      'http://catalog.test/internal/skus/sku-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('uses API_GATEWAY_URL when GATEWAY_BASE_URL is not configured', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          skuId: 'sku-1',
          status: 'ACTIVE',
          unitPriceAmount: '100',
          currencyCode: 'VND',
          productSnapshot: {
            shopId: '10000000-0000-4000-8000-000000000003',
          },
        },
      }),
    }));
    vi.stubGlobal('fetch', fetch);

    await makeClient({ gatewayKey: 'API_GATEWAY_URL' }).getActiveSku('sku-1');

    expect(fetch).toHaveBeenCalledWith(
      'http://catalog.test/internal/skus/sku-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('enriches seller display data when Commerce service token is configured', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            skuId: 'sku-1',
            status: 'ACTIVE',
            unitPriceAmount: '100',
            currencyCode: 'VND',
            productSnapshot: {
              shopId: '10000000-0000-4000-8000-000000000003',
            },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            sellerName: 'Demo Seller One',
            shopName: 'Demo Seller One Store',
          },
        }),
      });
    vi.stubGlobal('fetch', fetch);

    const result = await makeClient({ withSellerToken: true }).getActiveSku(
      'sku-1',
    );

    expect(result.productSnapshot).toMatchObject({
      sellerName: 'Demo Seller One',
      shopName: 'Demo Seller One Store',
    });
    expect(fetch).toHaveBeenLastCalledWith(
      'http://gateway.test/internal/v1/identity/internal/service-auth/users/10000000-0000-4000-8000-000000000003/seller-profile',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('rejects inactive SKUs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            skuId: 'sku-1',
            status: 'INACTIVE',
            unitPriceAmount: '100',
            currencyCode: 'VND',
            productSnapshot: {},
          },
        }),
      })),
    );

    await expect(makeClient().getActiveSku('sku-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('fails explicitly when Catalog returns an invalid contract response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: { skuId: 'sku-1', status: 'ACTIVE', unitPriceAmount: 1 },
        }),
      })),
    );

    await expect(makeClient().getActiveSku('sku-1')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
