import { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import { RabbitMQConnection, RabbitMQConsumer } from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { FulfillmentInventoryClient } from '../checkout/fulfillment-inventory.client.js';
import { AuctionOrdersConsumerService } from './auction-orders.consumer.service.js';

const auctionId = '30000000-0000-4000-8000-000000000001';
const winnerId = '10000000-0000-4000-8000-000000000002';
const envelope = (
  eventType: string,
  payload: Record<string, unknown>,
): EventEnvelope =>
  ({
    eventId: '50000000-0000-4000-8000-000000000001',
    eventType,
    eventVersion: 1,
    producer: 'auction-service',
    timestamp: '2026-11-13T10:00:00.000Z',
    traceId: '50000000-0000-4000-8000-000000000001',
    payload,
  }) as EventEnvelope;

function makeService(db: DataSource, fulfillment: FulfillmentInventoryClient) {
  return new AuctionOrdersConsumerService(
    db,
    { onDisconnect: vi.fn(() => vi.fn()) } as unknown as RabbitMQConnection,
    {} as RabbitMQConsumer,
    fulfillment,
    { get: vi.fn() } as unknown as ConfigService,
  );
}

describe('AuctionOrdersConsumerService', () => {
  it('reserves one SKU through the auction payment deadline when AuctionWon arrives', async () => {
    const managerQuery = vi.fn().mockResolvedValue([]);
    const db = {
      query: vi.fn().mockResolvedValue([]),
      transaction: vi.fn(async (callback: (manager: unknown) => unknown) =>
        callback({ query: managerQuery }),
      ),
    } as unknown as DataSource;
    const fulfillment = {
      reserve: vi.fn().mockResolvedValue({
        reservationId: auctionId,
        expiresAt: '2026-11-14T10:00:00.000Z',
      }),
      release: vi.fn(),
    } as unknown as FulfillmentInventoryClient;
    const service = makeService(db, fulfillment);

    await expect(
      service.handleEnvelope(
        envelope('AuctionWon', {
          auctionId,
          settlementId: '40000000-0000-4000-8000-000000000001',
          productId: '20000000-0000-4000-8000-000000000001',
          skuId: '20000000-0000-4000-8000-000000000002',
          quantity: 1,
          winnerId,
          sellerId: '10000000-0000-4000-8000-000000000001',
          finalPrice: '115.00',
          paymentDeadline: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          currency: 'VND',
        }),
      ),
    ).resolves.toBe('ack');
    expect(fulfillment.reserve).toHaveBeenCalledWith(
      auctionId,
      winnerId,
      [{ skuId: '20000000-0000-4000-8000-000000000002', quantity: 1 }],
      expect.any(Number),
    );
    const insert = managerQuery.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO commerce.auction_order_requests'),
    );
    expect(insert?.[1]).toContain('115');
    expect(insert?.[1]).toContain('2026-11-14T10:00:00.000Z');
  });

  it('releases the reservation and cancels an unpaid order on timeout', async () => {
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('RETURNING id')) return [{ id: '1' }];
      if (sql.includes('RETURNING inventory_reservation_id'))
        return [{ inventory_reservation_id: auctionId, order_id: 'order-1' }];
      return [];
    });
    const db = {
      query: vi
        .fn()
        .mockResolvedValue([{ inventory_reservation_id: auctionId }]),
      transaction: vi.fn(async (callback: (manager: unknown) => unknown) =>
        callback({ query: managerQuery }),
      ),
    } as unknown as DataSource;
    const fulfillment = {
      reserve: vi.fn(),
      release: vi.fn().mockResolvedValue(undefined),
    } as unknown as FulfillmentInventoryClient;
    const service = makeService(db, fulfillment);

    await service.handleEnvelope(
      envelope('AuctionPaymentTimeout', { auctionId, orderId: 'order-1' }),
    );
    expect(fulfillment.release).toHaveBeenCalledWith(auctionId);
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        String(sql).includes("SET status='CANCELLED', payment_status='FAILED'"),
      ),
    ).toBe(true);
  });
});
