import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CatalogSkuClient } from '../cart/catalog-sku.client.js';
import {
  CheckoutAddressDto,
  ConfirmCheckoutDto,
} from './dto/confirm-checkout.dto.js';
import { CheckoutConfirmationService } from './checkout-confirmation.service.js';
import { FulfillmentInventoryClient } from './fulfillment-inventory.client.js';

const confirmation: ConfirmCheckoutDto = {
  address: {
    recipientName: ' Buyer ',
    phone: '+84901234567',
    addressLine1: ' Street 1 ',
    addressLine2: '',
    district: 'District 1',
    city: 'Ho Chi Minh City',
    postalCode: '700000',
    countryCode: 'VN',
  },
  paymentMethod: 'PAYOS',
};

const checkout = {
  id: 'checkout-1',
  buyer_user_id: 'user-1',
  cart_id: 'cart-1',
  status: 'OPEN',
  expires_at: new Date(Date.now() + 10 * 60_000),
  is_expired: false,
  address_snapshot: {},
  pricing_snapshot: {
    selectedCartItemIds: ['11111111-1111-4111-8111-111111111111'],
    lines: [
      {
        skuId: 'sku-1',
        quantity: 2,
        unitPriceAmount: '125000',
        lineTotalAmount: '250000',
      },
    ],
  },
  subtotal_amount: '250000',
  discount_amount: '5000',
  shipping_amount: '0',
  total_amount: '245000',
  payment_method: null,
  confirmation_hash: null,
  inventory_reservation_id: null,
  inventory_reservation_expires_at: null,
  inventory_reservation_status: 'PENDING' as const,
};

function makeService(
  options: {
    checkout?: typeof checkout & { order_id?: string | null };
    existingOrderId?: string | null;
    items?: Array<{ id?: string; sku_id: string; quantity: number }>;
    price?: string;
    availableStock?: number;
    reservationError?: Error;
    productSnapshot?: Record<string, unknown>;
  } = {},
) {
  let createdOrderId: string | null = options.existingOrderId ?? null;
  const insertedOrderItems: unknown[][] = [];
  const insertedOutboxEvents: unknown[][] = [];
  const managerQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM commerce.checkout_sessions'))
      return [options.checkout ?? checkout];
    if (sql.includes('FROM commerce.orders')) {
      return createdOrderId ? [{ id: createdOrderId }] : [];
    }
    if (sql.includes('INSERT INTO commerce.orders')) {
      createdOrderId = String(params[0]);
      expect(sql).toContain('payment_method');
      expect(['PAYOS', 'CASH_ON_DELIVERY']).toContain(params[4]);
      return [];
    }
    if (sql.includes('INSERT INTO commerce.order_items')) {
      insertedOrderItems.push(params);
      return [];
    }
    if (sql.includes('INSERT INTO commerce.order_status_history')) {
      return [];
    }
    if (sql.includes('INSERT INTO commerce.outbox_events')) {
      insertedOutboxEvents.push(params);
      return [];
    }
    if (sql.includes('FROM commerce.carts')) return [{ id: 'cart-1' }];
    if (sql.includes('FROM commerce.cart_items')) {
      const items = options.items ?? [
        {
          id: '11111111-1111-4111-8111-111111111111',
          sku_id: 'sku-1',
          quantity: 2,
        },
      ];
      const selectedIds = params[1] as string[] | null;
      return selectedIds
        ? items.filter(
            (item) => 'id' in item && selectedIds.includes(String(item.id)),
          )
        : items;
    }
    if (sql.includes('UPDATE commerce.checkout_sessions')) {
      if (options.checkout) return [options.checkout];
      return [
        {
          ...checkout,
          status: 'OPEN',
          address_snapshot: confirmation.address,
          payment_method: 'PAYOS',
          confirmation_hash: 'hash',
          inventory_reservation_id: 'checkout-1',
          inventory_reservation_expires_at: new Date(Date.now() + 30 * 60_000),
          inventory_reservation_status: 'RESERVED',
        },
      ];
    }
    if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const manager = { query: managerQuery } as unknown as EntityManager;
  const db = {
    query: vi.fn(async (_sql: string, params: unknown[] = []) =>
      params[1] === 'user-1' ? [options.checkout ?? checkout] : [],
    ),
    transaction: <T>(callback: (entityManager: EntityManager) => Promise<T>) =>
      callback(manager),
  } as unknown as DataSource;
  const catalog = {
    getActiveSku: vi.fn(async () => ({
      skuId: 'sku-1',
      status: 'ACTIVE' as const,
      unitPriceAmount: options.price ?? '125000',
      currencyCode: 'VND' as const,
      productSnapshot: options.productSnapshot ?? {
        name: 'Product',
        shopId: 'shop-1',
      },
      availableStock: options.availableStock ?? 5,
    })),
  } as unknown as CatalogSkuClient;
  const fulfillment = {
    reserve: vi.fn(async () => {
      if (options.reservationError) throw options.reservationError;
      return {
        reservationId: 'checkout-1',
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        allocations: [
          {
            orderItemRef: 'order-item-1',
            skuId: 'sku-1',
            warehouseId: '22222222-2222-4222-8222-222222222222',
          },
        ],
      };
    }),
    createShipment: vi.fn(async () => ({ shipmentId: 'shipment-1' })),
  } as unknown as FulfillmentInventoryClient;
  return {
    service: new CheckoutConfirmationService(db, catalog, fulfillment),
    managerQuery,
    catalog,
    fulfillment,
    insertedOrderItems,
    insertedOutboxEvents,
  };
}

describe('CheckoutConfirmationService', () => {
  it('rejects confirmation for a seller-owned SKU before reserving inventory', async () => {
    const { service, fulfillment } = makeService({
      productSnapshot: {
        productId: '11111111-1111-4111-8111-111111111111',
        shopId: 'user-1',
        name: 'Product',
      },
    });

    await expect(
      service.confirm('user-1', 'checkout-1', confirmation),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({
        code: 'CANNOT_PURCHASE_OWN_PRODUCT',
      }),
    });
    expect(fulfillment.reserve).not.toHaveBeenCalled();
  });

  it('returns a checkout with orderId only to its owning user', async () => {
    const { service } = makeService({
      checkout: { ...checkout, order_id: 'order-1' },
    });

    await expect(service.get('user-1', 'checkout-1')).resolves.toMatchObject({
      checkoutSessionId: 'checkout-1',
      orderId: 'order-1',
      status: 'OPEN',
    });
    await expect(
      service.get('another-user', 'checkout-1'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('rechecks the cart and current prices, reserves inventory, and creates an order idempotently', async () => {
    const productUuid = '11111111-1111-4111-8111-111111111111';
    const sellerUuid = '22222222-2222-4222-8222-222222222222';
    const {
      service,
      catalog,
      fulfillment,
      insertedOrderItems,
      insertedOutboxEvents,
    } = makeService({
      productSnapshot: {
        productId: productUuid,
        shopId: sellerUuid,
        name: 'Product',
      },
    });

    const result = await service.confirm('user-1', 'checkout-1', confirmation);

    expect(catalog.getActiveSku.mock.calls[0]).toEqual(['sku-1']);
    expect(fulfillment.reserve.mock.calls[0]).toEqual([
      'checkout-1',
      'user-1',
      [expect.objectContaining({ skuId: 'sku-1', quantity: 2 })],
      undefined,
      expect.any(String),
    ]);
    expect(result).toMatchObject({
      checkoutSessionId: 'checkout-1',
      orderId: expect.any(String),
      paymentMethod: 'PAYOS',
      inventoryReservation: { reservationId: 'checkout-1', status: 'RESERVED' },
      totals: {
        subtotalAmount: '250000',
        discountAmount: '5000',
        totalAmount: '245000',
      },
    });
    expect(insertedOrderItems).toHaveLength(1);
    expect(insertedOrderItems[0][2]).toBe(productUuid);
    expect(insertedOrderItems[0][3]).toBe(sellerUuid);
    expect(JSON.parse(String(insertedOrderItems[0][5]))).toMatchObject({
      productId: productUuid,
      shopId: sellerUuid,
      name: 'Product',
    });
    expect(insertedOutboxEvents).toHaveLength(1);
  });

  it('creates a shipment before completing cash-on-delivery checkout', async () => {
    const codConfirmation = {
      ...confirmation,
      paymentMethod: 'CASH_ON_DELIVERY' as const,
    };
    const { service, fulfillment } = makeService();

    await service.confirm('user-1', 'checkout-1', codConfirmation);

    expect(fulfillment.createShipment).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: expect.any(String),
        warehouseId: expect.any(String),
        carrier: 'GHN',
        serviceType: 'STANDARD',
        shippingFee: 0,
        parcel: { itemCount: 2 },
      }),
      'cod-checkout:checkout-1',
    );
  });

  it('confirms and reserves only the cart lines recorded in the quote', async () => {
    const selectedId = '11111111-1111-4111-8111-111111111111';
    const { service, fulfillment } = makeService({
      checkout: {
        ...checkout,
        pricing_snapshot: {
          ...checkout.pricing_snapshot,
          selectedCartItemIds: [selectedId],
        },
      },
      items: [
        { id: selectedId, sku_id: 'sku-1', quantity: 2 },
        {
          id: '22222222-2222-4222-8222-222222222222',
          sku_id: 'sku-unchecked',
          quantity: 5,
        },
      ],
    });

    await service.confirm('user-1', 'checkout-1', confirmation);

    expect(fulfillment.reserve).toHaveBeenCalledWith(
      'checkout-1',
      'user-1',
      [expect.objectContaining({ skuId: 'sku-1', quantity: 2 })],
      undefined,
      expect.any(String),
    );
  });

  it('stores NULL product_id and seller_id when snapshot IDs are not UUIDs', async () => {
    const { service, insertedOrderItems } = makeService({
      productSnapshot: {
        productId: 'legacy-product-id',
        shopId: 'shop-1',
        name: 'Product',
      },
    });

    const result = await service.confirm('user-1', 'checkout-1', confirmation);

    expect(result.orderId).toEqual(expect.any(String));
    expect(insertedOrderItems[0][2]).toBeNull();
    expect(insertedOrderItems[0][3]).toBeNull();
  });

  it('rejects when Catalog price changed after the quote without reserving stock', async () => {
    const { service, fulfillment } = makeService({ price: '130000' });

    await expect(
      service.confirm('user-1', 'checkout-1', confirmation),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(fulfillment.reserve.mock.calls).toHaveLength(0);
  });

  it('returns the prior reservation and orderId on an identical confirmation retry', async () => {
    const address = {
      recipientName: 'Buyer',
      phone: '+84901234567',
      addressLine1: 'Street 1',
      addressLine2: '',
      district: 'District 1',
      city: 'Ho Chi Minh City',
      postalCode: '700000',
      countryCode: 'VN',
    };
    const confirmationHash = createHash('sha256')
      .update(JSON.stringify({ address, paymentMethod: 'PAYOS' }))
      .digest('hex');
    const reservedCheckout = {
      ...checkout,
      address_snapshot: address,
      shipping_amount: '0',
      payment_method: 'PAYOS',
      confirmation_hash: confirmationHash,
      inventory_reservation_id: 'checkout-1',
      inventory_reservation_expires_at: new Date(Date.now() + 30 * 60_000),
      inventory_reservation_status: 'RESERVED' as const,
    };
    const { service, fulfillment, catalog } = makeService({
      checkout: reservedCheckout,
      existingOrderId: 'order-existing-1',
    });

    const result = await service.confirm('user-1', 'checkout-1', confirmation);

    expect(result.orderId).toBe('order-existing-1');
    expect(result.inventoryReservation.status).toBe('RESERVED');
    expect(fulfillment.reserve.mock.calls).toHaveLength(0);
    expect(catalog.getActiveSku.mock.calls).toHaveLength(0);
  });

  it('rejects when cart quantity exceeds reported availability', async () => {
    const { service, fulfillment } = makeService({ availableStock: 1 });

    await expect(
      service.confirm('user-1', 'checkout-1', confirmation),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(fulfillment.reserve.mock.calls).toHaveLength(0);
  });

  it('cancels checkout and releases promotion if Fulfillment denies the reservation', async () => {
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('FROM commerce.checkout_sessions')) return [checkout];
      if (sql.includes('FROM commerce.carts')) return [{ id: 'cart-1' }];
      if (sql.includes('FROM commerce.cart_items'))
        return [
          {
            id: '11111111-1111-4111-8111-111111111111',
            sku_id: 'sku-1',
            quantity: 2,
          },
        ];
      if (sql.includes('UPDATE commerce.checkout_sessions')) return [];
      if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    });
    const manager = { query: managerQuery } as unknown as EntityManager;
    const db = {
      transaction: <T>(
        callback: (entityManager: EntityManager) => Promise<T>,
      ) => callback(manager),
    } as unknown as DataSource;
    const catalog = {
      getActiveSku: vi.fn(async () => ({
        skuId: 'sku-1',
        status: 'ACTIVE' as const,
        unitPriceAmount: '125000',
        currencyCode: 'VND' as const,
        productSnapshot: {},
        availableStock: 5,
      })),
    } as unknown as CatalogSkuClient;
    const fulfillment = {
      reserve: vi.fn(async () => {
        throw new ConflictException('Insufficient inventory');
      }),
    } as unknown as FulfillmentInventoryClient;
    const service = new CheckoutConfirmationService(db, catalog, fulfillment);

    await expect(
      service.confirm('user-1', 'checkout-1', confirmation),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        sql.includes("SET status = 'CANCELLED'"),
      ),
    ).toBe(true);
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        sql.includes("SET status = 'RELEASED'"),
      ),
    ).toBe(true);
  });

  it('accepts both local and international Vietnamese phone formats in CheckoutAddressDto', async () => {
    const local = plainToInstance(CheckoutAddressDto, {
      ...confirmation.address,
      phone: '0919000001',
    });
    const international = plainToInstance(CheckoutAddressDto, {
      ...confirmation.address,
      phone: '+84919000001',
    });
    const invalid = plainToInstance(CheckoutAddressDto, {
      ...confirmation.address,
      phone: '12345',
    });

    const localErrors = await validate(local);
    const intlErrors = await validate(international);
    const invalidErrors = await validate(invalid);

    expect(localErrors.some((e) => e.property === 'phone')).toBe(false);
    expect(intlErrors.some((e) => e.property === 'phone')).toBe(false);
    expect(invalidErrors.some((e) => e.property === 'phone')).toBe(true);
  });
});
