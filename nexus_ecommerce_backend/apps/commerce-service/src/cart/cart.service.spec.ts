import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { CatalogSkuClient } from './catalog-sku.client.js';
import type { CatalogSkuSnapshot } from './catalog-sku.client.js';
import { CartService } from './cart.service.js';

const createdAt = new Date('2026-10-18T00:00:00.000Z');

const skuSnapshot = {
  skuId: 'sku-1',
  status: 'ACTIVE' as const,
  unitPriceAmount: '125000',
  currencyCode: 'VND' as const,
  productSnapshot: { name: 'Test item' },
  availableStock: 10,
};

function makeService(
  queryHandler: (sql: string, params: unknown[]) => unknown[],
  catalogResult: CatalogSkuSnapshot = skuSnapshot,
) {
  const query = vi.fn(async (sql: string, params: unknown[] = []) =>
    queryHandler(sql, params),
  );
  const manager = { query } as unknown as EntityManager;
  const db = {
    transaction: <T>(callback: (entityManager: EntityManager) => Promise<T>) =>
      callback(manager),
  } as unknown as DataSource;
  const config = {
    get: (key: string) => (key === 'CART_EXPIRATION_DAYS' ? '7' : undefined),
  } as ConfigService;
  const catalog = {
    getActiveSku: vi.fn(async () => catalogResult),
  } as unknown as CatalogSkuClient;

  return { service: new CartService(db, config, catalog), query, catalog };
}

describe('CartService', () => {
  it('creates a guest cart with a one-time token and adds its first SKU', async () => {
    const cart = {
      id: 'cart-guest-1',
      owner_user_id: null,
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.startsWith('INSERT INTO commerce.carts')) return [cart];
      if (sql.startsWith('INSERT INTO commerce.cart_items'))
        return [{ id: 'item-1' }];
      if (sql.includes('SET expires_at = NOW()')) return [cart];
      if (sql.includes('FROM commerce.cart_items WHERE cart_id')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    });

    const result = await service.addItem({}, { skuId: 'sku-1', quantity: 2 });

    expect(result.ownerType).toBe('GUEST');
    expect(result.cartId).toBe(cart.id);
    expect(result.guestCartToken).toMatch(/^[a-f0-9]{64}$/);
    expect(result.items).toEqual([]);
    const createCartParams = query.mock.calls.find(([sql]) =>
      sql.startsWith('INSERT INTO commerce.carts'),
    )?.[1];
    expect(createCartParams?.[1]).not.toBe(result.guestCartToken);
  });

  it('rejects adding a seller-owned SKU to the seller cart', async () => {
    const { service, catalog, query } = makeService(
      () => {
        throw new Error('Database should not be queried for self-purchase.');
      },
      {
        ...skuSnapshot,
        productSnapshot: { ...skuSnapshot.productSnapshot, shopId: 'seller-1' },
      },
    );

    await expect(
      service.addItem({ userId: 'seller-1' }, { skuId: 'sku-1', quantity: 1 }),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'CANNOT_PURCHASE_OWN_PRODUCT',
      }),
    });
    expect(catalog.getActiveSku).toHaveBeenCalledWith('sku-1');
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects updating a seller-owned SKU in the seller cart', async () => {
    const { service, query } = makeService(
      () => {
        throw new Error('Database should not be queried for self-purchase.');
      },
      {
        ...skuSnapshot,
        productSnapshot: { ...skuSnapshot.productSnapshot, shopId: 'seller-1' },
      },
    );

    await expect(
      service.updateItem({ userId: 'seller-1' }, 'sku-1', 1),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'CANNOT_PURCHASE_OWN_PRODUCT',
      }),
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects merging a guest cart containing a seller-owned SKU', async () => {
    const guestCart = {
      id: 'cart-guest-1',
      owner_user_id: null,
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'seller-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService(
      (sql) => {
        if (sql.includes('pg_advisory_xact_lock')) return [];
        if (
          sql.includes("status = 'ACTIVE' AND expires_at > NOW()") &&
          sql.includes('guest_token_hash = $1')
        )
          return [guestCart];
        if (
          sql.startsWith('UPDATE commerce.carts') &&
          sql.includes("status = 'EXPIRED'")
        )
          return [];
        if (sql.includes('owner_user_id = $1') && sql.includes('FOR UPDATE'))
          return [userCart];
        if (
          sql.includes('ORDER BY sku_id FOR UPDATE') &&
          sql.includes('cart_id = $1')
        )
          return [{ id: 'guest-item-1', sku_id: 'sku-1', quantity: 1 }];
        if (
          sql.includes('sku_id = ANY($2::varchar[])') &&
          sql.includes('FOR UPDATE')
        )
          return [];
        throw new Error(`Unexpected query: ${sql}`);
      },
      {
        ...skuSnapshot,
        productSnapshot: { ...skuSnapshot.productSnapshot, shopId: 'seller-1' },
      },
    );

    await expect(
      service.mergeGuestCart('seller-1', 'a'.repeat(64)),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'CANNOT_PURCHASE_OWN_PRODUCT',
      }),
    });
    expect(
      query.mock.calls.some(([sql]) =>
        String(sql).includes("SET status = 'CONVERTED'"),
      ),
    ).toBe(false);
  });

  it('merges guest SKU quantities after stock validation and makes the operation idempotent', async () => {
    const guestToken = 'a'.repeat(64);
    const guestCart = {
      id: 'cart-guest-1',
      owner_user_id: null,
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'user-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (
        sql.includes("status = 'ACTIVE' AND expires_at > NOW()") &&
        sql.includes('guest_token_hash = $1')
      )
        return [guestCart];
      if (
        sql.includes("status = 'CONVERTED'") &&
        sql.includes('guest_token_hash = $1')
      )
        return [];
      if (
        sql.startsWith('UPDATE commerce.carts') &&
        sql.includes("status = 'EXPIRED'")
      )
        return [];
      if (sql.includes('owner_user_id = $1') && sql.includes('FOR UPDATE'))
        return [];
      if (sql.startsWith('INSERT INTO commerce.carts')) return [userCart];
      if (
        sql.includes('ORDER BY sku_id FOR UPDATE') &&
        sql.includes('cart_id = $1')
      ) {
        return [{ id: 'guest-item-1', sku_id: 'sku-1', quantity: 2 }];
      }
      if (sql.includes('sku_id = ANY($2::varchar[])')) {
        return [{ sku_id: 'sku-1', quantity: 1 }];
      }
      if (sql.startsWith('INSERT INTO commerce.cart_items')) return [];
      if (sql.includes("SET status = 'CONVERTED', merged_into_cart_id = $2"))
        return [];
      if (sql.includes('SET expires_at = NOW()')) return [userCart];
      if (sql.includes('FROM commerce.cart_items WHERE cart_id')) {
        return [
          {
            id: 'item-1',
            sku_id: 'sku-1',
            quantity: 3,
            created_at: createdAt,
            updated_at: createdAt,
            last_seen_price_amount: null,
            last_seen_price_currency: null,
            last_seen_product_snapshot: null,
            last_seen_at: null,
          },
        ];
      }
      throw new Error(`Unexpected query: ${sql}`);
    });

    const result = await service.mergeGuestCart('user-1', guestToken);

    expect(result.ownerType).toBe('USER');
    expect(result.cartId).toBe(userCart.id);
    expect(result.items).toEqual([
      {
        id: 'item-1',
        skuId: 'sku-1',
        quantity: 3,
        createdAt,
        updatedAt: createdAt,
      },
    ]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(
        "SET status = 'CONVERTED', merged_into_cart_id = $2",
      ),
      [guestCart.id, userCart.id],
    );
    expect(result).not.toHaveProperty('guestCartToken');
  });

  it('rejects a merged quantity that exceeds stock without converting the guest cart', async () => {
    const guestCart = {
      id: 'cart-guest-1',
      owner_user_id: null,
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'user-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService(
      (sql) => {
        if (sql.includes('pg_advisory_xact_lock')) return [];
        if (
          sql.includes("status = 'ACTIVE' AND expires_at > NOW()") &&
          sql.includes('guest_token_hash = $1')
        )
          return [guestCart];
        if (
          sql.startsWith('UPDATE commerce.carts') &&
          sql.includes("status = 'EXPIRED'")
        )
          return [];
        if (sql.includes('owner_user_id = $1') && sql.includes('FOR UPDATE'))
          return [userCart];
        if (
          sql.includes('ORDER BY sku_id FOR UPDATE') &&
          sql.includes('cart_id = $1')
        ) {
          return [{ id: 'guest-item-1', sku_id: 'sku-1', quantity: 2 }];
        }
        if (sql.includes('sku_id = ANY($2::varchar[])'))
          return [{ sku_id: 'sku-1', quantity: 1 }];
        if (
          sql.includes("status = 'CONVERTED'") &&
          sql.includes('guest_token_hash = $1')
        )
          return [];
        throw new Error(`Unexpected query: ${sql}`);
      },
      { ...skuSnapshot, availableStock: 2 },
    );

    await expect(
      service.mergeGuestCart('user-1', 'a'.repeat(64)),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(
      query.mock.calls.some(([sql]) =>
        sql.includes("SET status = 'CONVERTED'"),
      ),
    ).toBe(false);
  });

  it('returns the already-merged user cart on a retry without adding lines again', async () => {
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'user-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (
        sql.includes("status = 'ACTIVE' AND expires_at > NOW()") &&
        sql.includes('guest_token_hash = $1')
      )
        return [];
      if (
        sql.includes("status = 'CONVERTED'") &&
        sql.includes('guest_token_hash = $1')
      ) {
        return [
          {
            id: 'cart-guest-1',
            owner_user_id: null,
            status: 'CONVERTED',
            merged_into_cart_id: userCart.id,
          },
        ];
      }
      if (sql.includes('WHERE id = $1 AND owner_user_id = $2'))
        return [userCart];
      if (sql.includes('FROM commerce.cart_items WHERE cart_id')) {
        return [
          {
            id: 'item-1',
            sku_id: 'sku-1',
            quantity: 3,
            created_at: createdAt,
            updated_at: createdAt,
            last_seen_price_amount: null,
            last_seen_price_currency: null,
            last_seen_product_snapshot: null,
            last_seen_at: null,
          },
        ];
      }
      throw new Error(`Unexpected query: ${sql}`);
    });

    const result = await service.mergeGuestCart('user-1', 'a'.repeat(64));

    expect(result.cartId).toBe(userCart.id);
    expect(result.items[0].quantity).toBe(3);
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith('INSERT INTO commerce.cart_items'),
      ),
    ).toBe(false);
  });

  it('rejects an unknown guest token when merging', async () => {
    const { service, query } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (
        sql.includes("status = 'ACTIVE' AND expires_at > NOW()") &&
        sql.includes('guest_token_hash = $1')
      )
        return [];
      if (
        sql.includes("status = 'CONVERTED'") &&
        sql.includes('guest_token_hash = $1')
      )
        return [];
      throw new Error(`Unexpected query: ${sql}`);
    });

    await expect(
      service.mergeGuestCart('user-1', 'a'.repeat(64)),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith('INSERT INTO commerce.carts'),
      ),
    ).toBe(false);
  });

  it('merges even when availableStock is undefined (inventory belongs to Fulfillment)', async () => {
    const guestCart = {
      id: 'cart-guest-1',
      owner_user_id: null,
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'user-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService(
      (sql) => {
        if (sql.includes('pg_advisory_xact_lock')) return [];
        if (
          sql.includes("status = 'ACTIVE' AND expires_at > NOW()") &&
          sql.includes('guest_token_hash = $1')
        )
          return [guestCart];
        if (
          sql.startsWith('UPDATE commerce.carts') &&
          sql.includes("status = 'EXPIRED'")
        )
          return [];
        if (sql.includes('owner_user_id = $1') && sql.includes('FOR UPDATE'))
          return [userCart];
        if (
          sql.includes('ORDER BY sku_id FOR UPDATE') &&
          sql.includes('cart_id = $1')
        ) {
          return [{ id: 'guest-item-1', sku_id: 'sku-1', quantity: 2 }];
        }
        if (sql.includes('sku_id = ANY($2::varchar[])')) return [];
        if (sql.startsWith('INSERT INTO commerce.cart_items')) {
          return [{ id: 'merged-item-1' }];
        }
        if (sql.startsWith('UPDATE commerce.carts')) {
          return [{ id: 'cart-guest-1' }];
        }
        if (sql.startsWith('SELECT id, sku_id, quantity')) {
          return [
            {
              id: 'merged-item-1',
              sku_id: 'sku-1',
              quantity: 2,
              created_at: createdAt,
              updated_at: createdAt,
            },
          ];
        }
        if (
          sql.includes("status = 'CONVERTED'") &&
          sql.includes('guest_token_hash = $1')
        )
          return [];
        throw new Error(`Unexpected query: ${sql}`);
      },
      {
        skuId: 'sku-1',
        status: 'ACTIVE',
        unitPriceAmount: '125000',
        currencyCode: 'VND',
        productSnapshot: { name: 'Test item' },
      },
    );

    const result = await service.mergeGuestCart('user-1', 'a'.repeat(64));
    expect(result.items).toHaveLength(1);
    expect(result.items[0].quantity).toBe(2);
  });

  it('rejects invalid quantities before contacting Catalog or the database', async () => {
    const { service, catalog, query } = makeService(() => {
      throw new Error('Database should not be queried for invalid quantities.');
    });

    await expect(
      service.addItem({}, { skuId: 'sku-1', quantity: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(catalog.getActiveSku).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects an expired guest token instead of creating another guest cart', async () => {
    const { service, query } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.startsWith('UPDATE commerce.carts')) return [];
      if (sql.includes('guest_token_hash = $1') && sql.includes('FOR UPDATE'))
        return [];
      throw new Error(`Unexpected query: ${sql}`);
    });

    await expect(service.getCart({}, 'a'.repeat(64))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith('INSERT INTO commerce.carts'),
      ),
    ).toBe(false);
  });

  it('reuses the existing active user cart instead of creating a duplicate', async () => {
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'user-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service, query } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.startsWith('UPDATE commerce.carts')) return [];
      if (sql.includes('owner_user_id = $1') && sql.includes('FOR UPDATE'))
        return [userCart];
      if (sql.includes('FROM commerce.cart_items WHERE cart_id')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    });

    const result = await service.getCart({ userId: 'user-1' });

    expect(result.cartId).toBe(userCart.id);
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith('INSERT INTO commerce.carts'),
      ),
    ).toBe(false);
  });

  it('keeps the user cart and guest cart isolated', async () => {
    const userCart = {
      id: 'cart-user-1',
      owner_user_id: 'user-1',
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const guestCart = {
      id: 'cart-guest-1',
      owner_user_id: null,
      status: 'ACTIVE',
      expires_at: createdAt,
      created_at: createdAt,
      updated_at: createdAt,
    };
    const { service } = makeService((sql) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.startsWith('UPDATE commerce.carts')) return [];
      if (sql.includes('owner_user_id = $1') && sql.includes('FOR UPDATE'))
        return [userCart];
      if (sql.includes('guest_token_hash = $1') && sql.includes('FOR UPDATE'))
        return [guestCart];
      if (sql.includes('FROM commerce.cart_items WHERE cart_id')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    });

    const userResult = await service.getCart({ userId: 'user-1' });
    const guestResult = await service.getCart({}, 'a'.repeat(64));

    expect(userResult.cartId).not.toBe(guestResult.cartId);
    expect(userResult.ownerType).toBe('USER');
    expect(guestResult.ownerType).toBe('GUEST');
  });
});
