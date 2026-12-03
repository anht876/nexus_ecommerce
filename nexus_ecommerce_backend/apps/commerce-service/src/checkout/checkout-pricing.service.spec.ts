import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { CatalogSkuClient } from '../cart/catalog-sku.client.js';
import { CheckoutPricingService } from './checkout-pricing.service.js';

const updatedAt = new Date('2026-10-19T00:00:00.000Z');
const cart = { id: 'cart-1' };
const cartItems = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    sku_id: 'sku-1',
    quantity: 2,
    updated_at: updatedAt,
  },
];
const activePromotion = {
  id: 'promotion-1',
  code: 'NEXUS10',
  discount_type: 'PERCENT' as const,
  discount_value: 1_000,
  maximum_discount_amount: '5000',
  minimum_order_amount: '0',
  usage_limit: null,
  per_user_limit: null,
  scope: 'PLATFORM' as const,
  shop_id: null,
  starts_at: new Date(Date.now() - 60_000),
  ends_at: new Date(Date.now() + 60_000),
  database_now: new Date(),
  status: 'ACTIVE',
};

function makeService(
  options: {
    latestItems?: typeof cartItems;
    cartItems?: typeof cartItems;
    promotions?: (typeof activePromotion)[];
    catalogShopId?: string;
    totalRedemptions?: string;
    userRedemptions?: string;
  } = {},
) {
  const activeItems = options.cartItems ?? cartItems;
  let cachedSession:
    | {
        id: string;
        cart_id: string;
        status: string;
        expires_at: Date;
        pricing_snapshot: Record<string, unknown>;
        request_hash: string;
      }
    | undefined;
  const dbQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM commerce.checkout_sessions')) {
      return cachedSession ? [cachedSession] : [];
    }
    if (
      sql.includes('FROM commerce.carts') &&
      sql.includes('owner_user_id = $1')
    )
      return [cart];
    if (
      sql.includes('FROM commerce.cart_items') &&
      sql.includes('WHERE cart_id = $1')
    ) {
      const selectedIds = params[1] as string[] | null;
      return selectedIds
        ? activeItems.filter((item) => selectedIds.includes(item.id))
        : activeItems;
    }
    throw new Error(`Unexpected database query: ${sql}`);
  });
  const managerQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('pg_advisory_xact_lock')) return [];
    if (
      sql.includes('FROM commerce.checkout_sessions') &&
      sql.includes('idempotency_key')
    ) {
      return cachedSession ? [cachedSession] : [];
    }
    if (sql.includes('FROM commerce.carts') && sql.includes('FOR UPDATE'))
      return [cart];
    if (
      sql.includes('FROM commerce.cart_items') &&
      sql.includes('FOR UPDATE')
    ) {
      const latestItems = options.latestItems ?? activeItems;
      const selectedIds = params[1] as string[] | null;
      return selectedIds
        ? latestItems.filter((item) => selectedIds.includes(item.id))
        : latestItems;
    }
    if (sql.includes('FROM commerce.promotions'))
      return options.promotions ?? [activePromotion];
    if (sql.includes('COUNT(*) FILTER')) {
      return [
        {
          total_redemptions: options.totalRedemptions ?? '0',
          user_redemptions: options.userRedemptions ?? '0',
        },
      ];
    }
    if (sql.includes('INSERT INTO commerce.idempotency_records')) return [];
    if (
      sql.includes('SELECT request_hash, state') &&
      sql.includes('FROM commerce.idempotency_records')
    )
      return [];
    if (sql.includes('UPDATE commerce.idempotency_records')) return [];
    if (sql.includes('INSERT INTO commerce.checkout_sessions')) {
      cachedSession = {
        id: String(params[0]),
        cart_id: String(params[2]),
        status: 'OPEN',
        expires_at: new Date('2026-10-19T00:15:00.000Z'),
        pricing_snapshot: JSON.parse(String(params[3])) as Record<
          string,
          unknown
        >,
        request_hash: String(params[9]),
      };
      return [{ expires_at: cachedSession.expires_at }];
    }
    if (sql.includes('INSERT INTO commerce.promotion_redemptions')) return [];
    throw new Error(`Unexpected transaction query: ${sql}`);
  });
  const manager = { query: managerQuery } as unknown as EntityManager;
  const db = {
    query: dbQuery,
    transaction: <T>(callback: (entityManager: EntityManager) => Promise<T>) =>
      callback(manager),
  } as unknown as DataSource;
  const config = {
    get: (key: string) =>
      key === 'CHECKOUT_TIMEOUT_MINUTES' ? '15' : undefined,
  } as ConfigService;
  const catalog = {
    getActiveSku: vi.fn(async () => ({
      skuId: 'sku-1',
      status: 'ACTIVE' as const,
      unitPriceAmount: '125000',
      currencyCode: 'VND' as const,
      productSnapshot: {
        name: 'Fresh Catalog name',
        ...(options.catalogShopId ? { shopId: options.catalogShopId } : {}),
      },
      availableStock: 10,
    })),
  } as unknown as CatalogSkuClient;

  return {
    service: new CheckoutPricingService(db, config, catalog),
    dbQuery,
    managerQuery,
    catalog,
  };
}

describe('CheckoutPricingService', () => {
  it('rejects direct-buy quote for seller-owned SKU', async () => {
    const { service, dbQuery } = makeService({ catalogShopId: 'user-1' });

    await expect(
      service.createQuote(
        'user-1',
        'direct-buy-own-product',
        undefined,
        undefined,
        { skuId: 'sku-1', quantity: 1 },
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'CANNOT_PURCHASE_OWN_PRODUCT',
      }),
    });
    expect(
      dbQuery.mock.calls.some(([sql]) =>
        String(sql).includes('FROM commerce.carts'),
      ),
    ).toBe(false);
  });

  it('creates a direct-buy quote without reading the cart', async () => {
    const { service, dbQuery, catalog } = makeService();
    const quote = await service.createQuote(
      'user-1',
      'direct-buy-1',
      undefined,
      undefined,
      { skuId: 'sku-1', quantity: 2 },
    );

    expect(quote.cartId).toBeNull();
    expect(quote.lines).toEqual([
      expect.objectContaining({ skuId: 'sku-1', quantity: 2 }),
    ]);
    expect(catalog.getActiveSku).toHaveBeenCalledWith('sku-1');
    expect(
      dbQuery.mock.calls.some(([sql]) =>
        String(sql).includes('FROM commerce.carts'),
      ),
    ).toBe(false);
  });

  it('rejects a quote with no selected cart items', async () => {
    const { service, dbQuery } = makeService();

    await expect(
      service.createQuote('user-1', 'empty-selection', undefined, []),
    ).rejects.toMatchObject({
      response: {
        code: 'CHECKOUT_SELECTION_EMPTY',
      },
    });
    expect(dbQuery).not.toHaveBeenCalled();
  });

  it('revalidates price, reserves a promotion, and persists an explicitly provisional snapshot', async () => {
    const { service, managerQuery, catalog } = makeService();

    const quote = await service.createQuote('user-1', 'request-1', 'NEXUS10', [
      cartItems[0].id,
    ]);

    expect(catalog.getActiveSku.mock.calls[0]).toEqual(['sku-1']);
    expect(quote.pricing).toMatchObject({
      currencyCode: 'VND',
      subtotalAmount: '250000',
      discountAmount: '5000',
      taxAmount: '0',
      shippingAmount: '0',
      totalAmount: '245000',
      taxStatus: 'DEFERRED',
      shippingStatus: 'DEFERRED',
    });

    expect(quote.finalTotal).toBe(false);
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        sql.includes("VALUES ($1, $2, NULL, $3, $4, $5, NOW(), 'RESERVED')"),
      ),
    ).toBe(true);

    const insert = managerQuery.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO commerce.checkout_sessions'),
    );
    expect(insert).toBeDefined();
    const savedSnapshot = JSON.parse(String(insert?.[1]?.[3])) as {
      lines: Array<{
        unitPriceAmount: string;
        productSnapshot: { name: string };
      }>;
      finalTotal: boolean;
    };
    expect(savedSnapshot.lines[0]).toMatchObject({
      unitPriceAmount: '125000',
      productSnapshot: { name: 'Fresh Catalog name' },
    });
    expect(savedSnapshot.finalTotal).toBe(false);
  });

  it('quotes only the selected cart lines and persists their IDs for confirmation', async () => {
    const secondLine = {
      id: '22222222-2222-4222-8222-222222222222',
      sku_id: 'sku-2',
      quantity: 1,
      updated_at: updatedAt,
    };
    const { service, managerQuery, catalog } = makeService({
      cartItems: [...cartItems, secondLine],
      promotions: [],
    });

    const quote = await service.createQuote(
      'user-1',
      'selected-only',
      undefined,
      [secondLine.id],
    );

    expect(quote.pricing.subtotalAmount).toBe('125000');
    expect(catalog.getActiveSku.mock.calls).toEqual([['sku-2']]);
    const insert = managerQuery.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO commerce.checkout_sessions'),
    );
    const snapshot = JSON.parse(String(insert?.[1]?.[3])) as {
      selectedCartItemIds: string[];
      lines: Array<{ skuId: string }>;
    };
    expect(snapshot.selectedCartItemIds).toEqual([secondLine.id]);
    expect(snapshot.lines.map((line) => line.skuId)).toEqual(['sku-2']);
  });

  it('does not apply a promotion when buyer leaves the code empty', async () => {
    const shopPromotion = {
      ...activePromotion,
      id: 'shop-promotion',
      code: 'SHOP20',
      discount_value: 2_000,
      scope: 'SHOP' as const,
      shop_id: 'shop-a',
      maximum_discount_amount: null,
    };
    const platformPromotion = {
      ...activePromotion,
      id: 'platform-promotion',
      code: 'PLATFORM5',
      discount_value: 500,
      maximum_discount_amount: null,
    };
    const { service } = makeService({
      promotions: [platformPromotion, shopPromotion],
      catalogShopId: 'shop-a',
    });

    const quote = await service.createQuote(
      'user-1',
      'request-shop',
      undefined,
      [cartItems[0].id],
    );

    expect(quote.pricing.discountAmount).toBe('0');
    expect(quote.pricing.promotion).toBeNull();
  });

  it('rejects an invalid promotion code instead of silently ignoring it', async () => {
    const { service } = makeService({ promotions: [] });

    await expect(
      service.createQuote('user-1', 'request-invalid', 'UNKNOWN', [
        cartItems[0].id,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    [
      'not_started',
      new Date(Date.now() + 60_000),
      new Date(Date.now() + 120_000),
    ],
    ['expired', new Date(Date.now() - 120_000), new Date(Date.now() - 60_000)],
  ])('rejects a promotion that is %s', async (_reason, startsAt, endsAt) => {
    const { service } = makeService({
      promotions: [
        { ...activePromotion, starts_at: startsAt, ends_at: endsAt },
      ],
    });

    await expect(
      service.createQuote('user-1', `window-${_reason}`, 'NEXUS10', [
        cartItems[0].id,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects redemption when the per-user usage limit is already reserved', async () => {
    const { service } = makeService({
      promotions: [{ ...activePromotion, per_user_limit: 1 }],
      userRedemptions: '1',
    });

    await expect(
      service.createQuote('user-1', 'per-user-limit', 'NEXUS10', [
        cartItems[0].id,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects redemption when the global usage limit is already reserved', async () => {
    const { service } = makeService({
      promotions: [{ ...activePromotion, usage_limit: 1 }],
      totalRedemptions: '1',
    });

    await expect(
      service.createQuote('user-1', 'global-limit', 'NEXUS10', [
        cartItems[0].id,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('replays the same checkout for an idempotent retry without reserving again', async () => {
    const { service, dbQuery, managerQuery } = makeService();

    const first = await service.createQuote('user-1', 'same-key', 'NEXUS10', [
      cartItems[0].id,
    ]);
    const second = await service.createQuote('user-1', 'same-key', 'NEXUS10', [
      cartItems[0].id,
    ]);

    expect(second).toEqual(first);
    expect(
      dbQuery.mock.calls.filter(([sql]) => sql.includes('FROM commerce.carts')),
    ).toHaveLength(1);
    expect(
      managerQuery.mock.calls.filter(([sql]) =>
        sql.includes('INSERT INTO commerce.promotion_redemptions'),
      ),
    ).toHaveLength(1);
  });

  it('rejects reuse of an idempotency key for a different promotion request', async () => {
    const { service } = makeService();
    await service.createQuote('user-1', 'same-key', 'NEXUS10', [
      cartItems[0].id,
    ]);

    await expect(
      service.createQuote('user-1', 'same-key', 'OTHER', [cartItems[0].id]),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a quote when cart contents change during Catalog price validation', async () => {
    const changedItems = [{ ...cartItems[0], quantity: 3 }];
    const { service, managerQuery } = makeService({
      latestItems: changedItems,
    });

    await expect(
      service.createQuote('user-1', 'changed-cart', undefined, [
        cartItems[0].id,
      ]),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        sql.includes('INSERT INTO commerce.checkout_sessions'),
      ),
    ).toBe(false);
  });
});
