import { describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { BuyerOrdersService } from './buyer-orders.service.js';
import { InvoiceStorage } from '../invoices/invoice-storage.js';
import { QueryBuyerOrdersDto } from './dto/query-buyer-orders.dto.js';

const buyerId = '11111111-1111-4111-8111-111111111111';
const orderId = '22222222-2222-4222-8222-222222222222';

function makeService() {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('COUNT(*)')) return [{ total: 0 }];
    return [];
  });
  const service = new BuyerOrdersService(
    { query } as unknown as DataSource,
    { get: vi.fn() } as unknown as ConfigService,
    {
      getSignedDownloadUrl: vi.fn(() => 'signed-url'),
    } as unknown as InvoiceStorage,
  );
  return { service, query };
}

describe('BuyerOrdersService', () => {
  it('returns an empty paginated history without requiring order rows', async () => {
    const { service } = makeService();

    await expect(
      service.listOrders(buyerId, new QueryBuyerOrdersDto()),
    ).resolves.toEqual({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('keeps buyer ownership in list and detail queries', async () => {
    const { service, query } = makeService();

    await service.listOrders(buyerId, new QueryBuyerOrdersDto());
    await expect(
      service.getOrderDetail(buyerId, orderId),
    ).rejects.toMatchObject({
      response: { code: 'ORDER_NOT_FOUND' },
    });

    expect(String(query.mock.calls[0]?.[0])).toContain('o.buyer_user_id = $1');
    expect(String(query.mock.calls[0]?.[0])).toContain(
      "o.status <> 'CANCELLED'",
    );
    expect(String(query.mock.calls[0]?.[0])).toContain('SELECT p.status');
    expect(String(query.mock.calls[0]?.[0])).toContain(") <> 'CANCELLED'");
    expect(String(query.mock.calls[2]?.[0])).toContain(
      "o.status <> 'CANCELLED'",
    );
    expect(String(query.mock.calls[2]?.[0])).toContain('SELECT p.status');
    expect(String(query.mock.calls[2]?.[0])).toContain(") <> 'CANCELLED'");
  });

  it('maps a cancelled latest payment attempt to cancelled buyer payment status', () => {
    const { service } = makeService();
    const toSummary = (
      service as unknown as {
        toSummary: (row: Record<string, unknown>) => Record<string, unknown>;
      }
    ).toSummary;

    expect(
      toSummary.call(service, {
        id: orderId,
        orderNumber: 'NEX-1001',
        status: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
        latestPaymentStatus: 'CANCELLED',
        orderPaymentMethod: 'PAYOS',
        items: [],
      }).paymentStatus,
    ).toBe('CANCELLED');
  });

  it('never exposes raw seller ID when snapshot has no display name', () => {
    const { service } = makeService();
    const snapshotSellerName = (
      service as unknown as {
        snapshotSellerName: (snapshot: Record<string, unknown>) => string;
      }
    ).snapshotSellerName;

    expect(
      snapshotSellerName.call(service, {
        shopId: '10000000-0000-4000-8000-000000000003',
      }),
    ).toBe('Người bán');
    expect(snapshotSellerName.call(service, { shopName: 'Demo Store' })).toBe(
      'Demo Store',
    );
  });

  it('accepts repeated refund statuses as parameterized filter values', async () => {
    const { service, query } = makeService();
    const filter = Object.assign(new QueryBuyerOrdersDto(), {
      status: ['CANCELLATION_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
    }) as QueryBuyerOrdersDto;

    await service.listOrders(buyerId, filter);

    expect(String(query.mock.calls[0]?.[0])).toContain(
      'o.status = ANY($2::text[])',
    );
    expect(query.mock.calls[0]?.[1]).toEqual([
      buyerId,
      ['CANCELLATION_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
    ]);
  });

  it('keeps a single status query compatible with the list filter', async () => {
    const { service, query } = makeService();
    const filter = Object.assign(new QueryBuyerOrdersDto(), {
      status: ['CANCELLATION_PENDING'],
    }) as QueryBuyerOrdersDto;

    await service.listOrders(buyerId, filter);

    expect(String(query.mock.calls[0]?.[0])).toContain(
      'o.status = ANY($2::text[])',
    );
    expect(query.mock.calls[0]?.[1]).toEqual([
      buyerId,
      ['CANCELLATION_PENDING'],
    ]);
  });
});
