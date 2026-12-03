import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { CatalogSkuClient } from '../cart/catalog-sku.client.js';
import { AuctionOrderService } from './auction-order.service.js';

const auctionId = '30000000-0000-4000-8000-000000000001';
const buyerId = '10000000-0000-4000-8000-000000000002';
const sellerId = '10000000-0000-4000-8000-000000000001';
const productId = '20000000-0000-4000-8000-000000000001';
const skuId = '20000000-0000-4000-8000-000000000002';

const request = {
  auction_id: auctionId,
  buyer_user_id: buyerId,
  seller_user_id: sellerId,
  product_id: productId,
  sku_id: skuId,
  quantity: 1,
  final_price: '115.00',
  payment_deadline: '2026-11-14T10:00:00.000Z',
  order_id: null,
  status: 'AWAITING_ADDRESS',
  is_expired: false,
};

const address = {
  recipientName: 'Nguyen Van A',
  phone: '+84901234567',
  addressLine1: '12 Nguyen Hue Street',
  district: 'District 1',
  city: 'Ho Chi Minh City',
  postalCode: '700000',
  countryCode: 'VN',
};

describe('AuctionOrderService', () => {
  it('creates an immutable one-unit auction order after the winner submits an address', async () => {
    const query = vi.fn().mockResolvedValue([request]);
    const managerQuery = vi.fn(async (sql: string) =>
      sql.includes('SELECT auction_id') ? [request] : [],
    );
    const db = {
      query,
      transaction: vi.fn(async (callback: (manager: unknown) => unknown) =>
        callback({ query: managerQuery }),
      ),
    } as unknown as DataSource;
    const catalog = {
      getActiveSku: vi.fn().mockResolvedValue({
        skuId,
        status: 'ACTIVE',
        unitPriceAmount: '200',
        currencyCode: 'VND',
        productSnapshot: { productId, name: 'Camera', skuAttributes: {} },
      }),
    } as unknown as CatalogSkuClient;
    const service = new AuctionOrderService(db, catalog);

    const result = await service.createOrder(buyerId, auctionId, address);

    expect(result).toMatchObject({ auctionId, status: 'ORDER_CREATED' });
    expect(result.orderId).toBeDefined();
    expect(catalog.getActiveSku).toHaveBeenCalledWith(skuId);
    expect(managerQuery.mock.calls[1][0]).toContain("'AUCTION'");
    expect(managerQuery.mock.calls[1][0]).toContain("'PAYOS'");
    expect(managerQuery.mock.calls[1][1]).toContain('115');
    expect(managerQuery.mock.calls[2][0]).toContain(
      'INSERT INTO commerce.order_items',
    );
    expect(managerQuery.mock.calls[2][0]).toContain('quantity');
    expect(managerQuery.mock.calls[3][0]).toContain("status='ORDER_CREATED'");
    expect(managerQuery.mock.calls[4][0]).toContain("'OrderCreated'");
    const orderPayload = JSON.parse(String(managerQuery.mock.calls[4][1][2]));
    expect(orderPayload.source).toEqual({ type: 'AUCTION', auctionId });
  });

  it('hides another buyer’s order request', async () => {
    const db = {
      query: vi.fn().mockResolvedValue([request]),
    } as unknown as DataSource;
    const service = new AuctionOrderService(db, {} as CatalogSkuClient);
    await expect(
      service.createOrder(sellerId, auctionId, address),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects order creation at the payment deadline', async () => {
    const db = {
      query: vi.fn().mockResolvedValue([{ ...request, is_expired: true }]),
    } as unknown as DataSource;
    const service = new AuctionOrderService(db, {} as CatalogSkuClient);
    await expect(
      service.createOrder(buyerId, auctionId, address),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
