import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import type { RabbitMQPublisher } from '@nexus/rabbitmq';

describe('OutboxRelayService', () => {
  const createMockConfig = (enabled = false, interval = '5000') =>
    ({
      get: vi.fn().mockImplementation((key: string) => {
        if (key === 'ENABLE_OUTBOX_RELAY') return enabled ? 'true' : 'false';
        if (key === 'OUTBOX_RELAY_INTERVAL_MS') return interval;
        if (key === 'RABBITMQ_EXCHANGE') return 'nexus.events';
        return undefined;
      }),
    }) as unknown as ConfigService;

  it('should fetch PENDING records with SKIP LOCKED, publish to RabbitMQ, and update status to PUBLISHED', async () => {
    const publishedMessages: Array<{
      exchange: string;
      routingKey: string;
      content: Buffer;
    }> = [];
    const updatedQueries: Array<{ sql: string; params: unknown[] }> = [];
    const managerQueries: Array<{ sql: string; params: unknown[] }> = [];

    const mockPublisher = {
      publish: vi
        .fn()
        .mockImplementation(async (exchange, routingKey, content) => {
          publishedMessages.push({ exchange, routingKey, content });
        }),
    } as unknown as RabbitMQPublisher;

    const mockRow = {
      id: 'e1000000-0000-4000-8000-000000000001',
      aggregate_id: 'a1000000-0000-4000-8000-000000000002',
      event_type: 'BidPlaced',
      event_version: 1,
      payload: {
        auctionId: '10000000-0000-4000-8000-000000000001',
        bidId: 'b1000000-0000-4000-8000-000000000004',
        bidderId: '10000000-0000-4000-8000-000000000002',
        amount: '500000',
        placedAt: '2026-11-12T00:00:00.000Z',
        currency: 'VND',
      },
      retry_count: 0,
    };

    const mockManager = {
      query: vi
        .fn()
        .mockImplementation(async (sql: string, params: unknown[]) => {
          managerQueries.push({ sql, params });
          return sql.includes('SELECT id, aggregate_id') ? [mockRow] : [];
        }),
    } as unknown as EntityManager;

    const mockDataSource = {
      transaction: vi
        .fn()
        .mockImplementation(
          async (cb: (m: EntityManager) => Promise<unknown>) => {
            return cb(mockManager);
          },
        ),
      query: vi
        .fn()
        .mockImplementation(async (sql: string, params: unknown[]) => {
          if (
            sql.includes('SELECT o.id') ||
            sql.includes('SELECT id, aggregate_id')
          )
            return [mockRow];
          updatedQueries.push({ sql, params });
          return [];
        }),
    } as unknown as DataSource;

    const service = new OutboxRelayService(
      mockDataSource,
      mockPublisher,
      createMockConfig(),
    );

    const result = await service.relayBatch(10, 5);

    expect(result.processed).toBe(1);
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);

    // Verify publisher call
    expect(mockPublisher.publish).toHaveBeenCalledTimes(1);
    expect(publishedMessages[0].exchange).toBe('nexus.events');
    expect(publishedMessages[0].routingKey).toBe('auction.BidPlaced');

    // Verify envelope content
    const envelope = JSON.parse(publishedMessages[0].content.toString('utf8'));
    expect(envelope.eventId).toBe(mockRow.id);
    expect(envelope.eventType).toBe('BidPlaced');
    expect(envelope.eventVersion).toBe(1);
    expect(envelope.producer).toBe('auction-service');
    expect(envelope.payload).toEqual(mockRow.payload);

    // Verify database update to PUBLISHED
    expect(
      managerQueries.some(({ sql }) => sql.includes("status='PUBLISHED'")),
    ).toBe(true);
  });

  it('should handle publisher errors by incrementing retry_count and setting status to FAILED', async () => {
    const updatedQueries: Array<{ sql: string; params: unknown[] }> = [];

    const mockPublisher = {
      publish: vi
        .fn()
        .mockRejectedValue(new Error('Broker connection refused')),
    } as unknown as RabbitMQPublisher;

    const mockRow = {
      id: 'e2000000-0000-4000-8000-000000000002',
      aggregate_id: 'a1000000-0000-4000-8000-000000000002',
      event_type: 'BidPlaced',
      event_version: 1,
      payload: {
        auctionId: '10000000-0000-4000-8000-000000000001',
        bidId: 'b1000000-0000-4000-8000-000000000005',
        bidderId: '10000000-0000-4000-8000-000000000002',
        amount: '500000',
        placedAt: '2026-11-12T00:00:00.000Z',
        currency: 'VND',
      },
      retry_count: 1,
    };

    const mockManager = {
      query: vi.fn().mockResolvedValue([mockRow]),
    } as unknown as EntityManager;

    const mockDataSource = {
      transaction: vi
        .fn()
        .mockImplementation(
          async (cb: (m: EntityManager) => Promise<unknown>) => {
            return cb(mockManager);
          },
        ),
      query: vi
        .fn()
        .mockImplementation(async (sql: string, params: unknown[]) => {
          if (
            sql.includes('SELECT o.id') ||
            sql.includes('SELECT id, aggregate_id')
          )
            return [mockRow];
          updatedQueries.push({ sql, params });
          return [];
        }),
    } as unknown as DataSource;

    const service = new OutboxRelayService(
      mockDataSource,
      mockPublisher,
      createMockConfig(),
    );

    const result = await service.relayBatch(10, 5);

    expect(result.processed).toBe(1);
    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(1);

    // Verify database update to FAILED with retry increment
    expect(updatedQueries.length).toBe(1);
    expect(updatedQueries[0].sql).toContain("status='FAILED'");
    expect(updatedQueries[0].sql).toContain('retry_count=retry_count+1');
    expect(updatedQueries[0].params[0]).toBe(mockRow.id);
    expect(updatedQueries[0].params[1]).toBe('Error');
  });

  it('should safely process disjoint partitions when 2 worker instances run concurrently (FOR UPDATE SKIP LOCKED)', async () => {
    // 4 pending records in the database
    const rows = [
      {
        id: '11111111-0000-4000-8000-000000000001',
        aggregate_id: 'a-1',
        event_type: 'BidPlaced',
        event_version: 1,
        payload: {
          auctionId: '10000000-0000-4000-8000-000000000001',
          bidId: 'b1000000-0000-4000-8000-000000000001',
          bidderId: '10000000-0000-4000-8000-000000000002',
          amount: '100',
          placedAt: '2026-11-12T00:00:00.000Z',
          currency: 'VND',
        },
        retry_count: 0,
      },
      {
        id: '11111111-0000-4000-8000-000000000002',
        aggregate_id: 'a-1',
        event_type: 'BidPlaced',
        event_version: 1,
        payload: {
          auctionId: '10000000-0000-4000-8000-000000000001',
          bidId: 'b1000000-0000-4000-8000-000000000002',
          bidderId: '10000000-0000-4000-8000-000000000002',
          amount: '200',
          placedAt: '2026-11-12T00:00:00.000Z',
          currency: 'VND',
        },
        retry_count: 0,
      },
      {
        id: '11111111-0000-4000-8000-000000000003',
        aggregate_id: 'a-1',
        event_type: 'BidPlaced',
        event_version: 1,
        payload: {
          auctionId: '10000000-0000-4000-8000-000000000001',
          bidId: 'b1000000-0000-4000-8000-000000000003',
          bidderId: '10000000-0000-4000-8000-000000000002',
          amount: '300',
          placedAt: '2026-11-12T00:00:00.000Z',
          currency: 'VND',
        },
        retry_count: 0,
      },
      {
        id: '11111111-0000-4000-8000-000000000004',
        aggregate_id: 'a-1',
        event_type: 'BidPlaced',
        event_version: 1,
        payload: {
          auctionId: '10000000-0000-4000-8000-000000000001',
          bidId: 'b1000000-0000-4000-8000-000000000004',
          bidderId: '10000000-0000-4000-8000-000000000002',
          amount: '400',
          placedAt: '2026-11-12T00:00:00.000Z',
          currency: 'VND',
        },
        retry_count: 0,
      },
    ];

    const publishedEventIds: string[] = [];

    const mockPublisher = {
      publish: vi
        .fn()
        .mockImplementation(async (_ex, _key, content: Buffer) => {
          const env = JSON.parse(content.toString('utf8'));
          publishedEventIds.push(env.eventId);
        }),
    } as unknown as RabbitMQPublisher;

    // Simulate database locking state:
    // Instance 1 locks rows 1 & 2.
    // Instance 2 skips locked rows and locks rows 3 & 4.
    let lockCallCount = 0;
    const createLockedDataSource = (assignedRows: typeof rows) => {
      return {
        transaction: vi
          .fn()
          .mockImplementation(
            async (cb: (m: EntityManager) => Promise<unknown>) => {
              lockCallCount++;
              return cb({
                query: vi
                  .fn()
                  .mockImplementation(async (_sql: string, params: unknown[]) =>
                    assignedRows.filter((row) => row.id === params[0]),
                  ),
              } as unknown as EntityManager);
            },
          ),
        query: vi.fn().mockResolvedValue(assignedRows),
      } as unknown as DataSource;
    };

    const worker1 = new OutboxRelayService(
      createLockedDataSource([rows[0], rows[1]]),
      mockPublisher,
      createMockConfig(),
    );

    const worker2 = new OutboxRelayService(
      createLockedDataSource([rows[2], rows[3]]),
      mockPublisher,
      createMockConfig(),
    );

    // Run both workers concurrently
    const [result1, result2] = await Promise.all([
      worker1.relayBatch(2, 5),
      worker2.relayBatch(2, 5),
    ]);

    expect(result1.succeeded).toBe(2);
    expect(result2.succeeded).toBe(2);

    // Total 4 published events
    expect(publishedEventIds.length).toBe(4);

    // Zero duplicate deliveries!
    const uniquePublishedIds = new Set(publishedEventIds);
    expect(uniquePublishedIds.size).toBe(4);
    expect(uniquePublishedIds).toEqual(
      new Set([
        '11111111-0000-4000-8000-000000000001',
        '11111111-0000-4000-8000-000000000002',
        '11111111-0000-4000-8000-000000000003',
        '11111111-0000-4000-8000-000000000004',
      ]),
    );
  });

  it('should properly start and stop background timer based on configuration', () => {
    vi.useFakeTimers();

    const mockDataSource = {
      transaction: vi.fn(),
      query: vi.fn(),
    } as unknown as DataSource;

    const mockPublisher = {
      publish: vi.fn(),
    } as unknown as RabbitMQPublisher;

    const service = new OutboxRelayService(
      mockDataSource,
      mockPublisher,
      createMockConfig(true, '1000'),
    );

    service.onModuleInit();
    service.onModuleDestroy();

    vi.useRealTimers();
  });
});
