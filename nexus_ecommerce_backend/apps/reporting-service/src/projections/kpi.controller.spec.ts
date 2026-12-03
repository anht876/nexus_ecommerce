import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainEventDto } from './dto/domain-event.dto.js';
import { KpiQueryDto } from './dto/kpi-query.dto.js';
import { KpiController } from './kpi.controller.js';
import { KpiProjectionService } from './kpi-projection.service.js';

describe('KpiController', () => {
  let controller: KpiController;
  let service: KpiProjectionService;

  const mockKpiSummary = {
    query: {
      dateWindow: 'ALL_TIME',
      window: 'ALL_TIME',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      dimensionType: 'OVERALL',
      dimensionValue: 'ALL',
    },
    metrics: {
      gmvAmount: '2450000',
      paidAmount: '2000000',
      refundedAmount: '300000',
      netRevenueAmount: '1700000',
      orderCount: 4,
      orderStatusCounts: { PAID: 2, CANCELLED: 1, REFUNDED: 1 },
      payments: { successCount: 2, failedCount: 1, failedAmount: '450000' },
      refunds: { count: 1, amount: '300000' },
      users: { newUsersCount: 2, activeUsersCount: 2 },
      products: { activeProductsCount: 2 },
      auctions: {
        auctionCount: 1,
        bidCount: 2,
        bidVolumeAmount: '3500000',
        highestBidAmount: '2000000',
      },
      deliveries: {
        deliveryCount: 2,
        deliveryStatusCounts: { IN_TRANSIT: 1, DELIVERED: 1 },
      },
    },
    freshness: {
      projectionName: 'KPI_OVERALL',
      lagSeconds: 0,
      status: 'FRESH',
    },
  };

  const mockFreshnessStatus = {
    projectionName: 'KPI_OVERALL',
    lastEventId: 'evt-001',
    lastEventType: 'commerce.order.created',
    lastEventTimestamp: '2026-10-22T08:00:00.000Z',
    lastProjectedAt: '2026-10-22T08:00:01.000Z',
    lagSeconds: 1,
    status: 'FRESH',
    eventsProcessedCount: 10,
    duplicatesDetectedCount: 1,
    reversalsProcessedCount: 2,
    eventualConsistencySla:
      'P99 projection lag < 5s; target SLA freshness window < 300s (eventual consistency).',
    consistency: {
      model: 'EVENTUAL_CONSISTENCY',
      slaStatement:
        'KPI projections are asynchronously computed with target freshness lag < 5 minutes (300 seconds).',
    },
  };

  beforeEach(async () => {
    const mockService = {
      getKpiSummary: vi.fn(async () => mockKpiSummary),
      getFreshnessStatus: vi.fn(async () => mockFreshnessStatus),
      processEvent: vi.fn(async (evt: DomainEventDto) => ({
        accepted: true,
        duplicate: false,
        applied: true,
      })),
      processBatch: vi.fn(async (events: DomainEventDto[]) => ({
        total: events.length,
        applied: events.length,
        duplicates: 0,
        reversals: 0,
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [KpiController],
      providers: [
        {
          provide: KpiProjectionService,
          useValue: mockService,
        },
      ],
    }).compile();

    controller = module.get<KpiController>(KpiController);
    service = module.get<KpiProjectionService>(KpiProjectionService);
  });

  it('delegates getKpis query to service', async () => {
    const query: KpiQueryDto = {
      window: 'ALL_TIME',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
    };
    const result = await controller.getKpis(query);
    expect(service.getKpiSummary).toHaveBeenCalledWith(query);
    expect(result).toEqual(mockKpiSummary);
  });

  it('delegates getFreshness to service', async () => {
    const result = await controller.getFreshness();
    expect(service.getFreshnessStatus).toHaveBeenCalled();
    expect(result.status).toBe('FRESH');
    expect(result.eventualConsistencySla).toContain('5s');
  });

  it('delegates ingestEvent to service', async () => {
    const event: DomainEventDto = {
      eventId: 'evt-test-1',
      eventType: 'commerce.order.created',
      aggregateId: 'ord-1',
      occurredAt: '2026-10-22T09:00:00.000Z',
      payload: { totalAmount: '100000' },
    };

    const result = await controller.ingestEvent(event);
    expect(service.processEvent).toHaveBeenCalledWith(event);
    expect(result.accepted).toBe(true);
  });

  it('delegates ingestBatch array to service', async () => {
    const events: DomainEventDto[] = [
      {
        eventId: 'evt-test-1',
        eventType: 'commerce.order.created',
        aggregateId: 'ord-1',
        occurredAt: '2026-10-22T09:00:00.000Z',
        payload: { totalAmount: '100000' },
      },
    ];

    const result = await controller.ingestBatch(events);
    expect(service.processBatch).toHaveBeenCalledWith(events);
    expect(result.total).toBe(1);
  });

  it('delegates ingestBatch object wrapper to service', async () => {
    const events: DomainEventDto[] = [
      {
        eventId: 'evt-test-2',
        eventType: 'commerce.order.created',
        aggregateId: 'ord-2',
        occurredAt: '2026-10-22T09:00:00.000Z',
        payload: { totalAmount: '200000' },
      },
    ];

    const result = await controller.ingestBatch({ events });
    expect(service.processBatch).toHaveBeenCalledWith(events);
    expect(result.total).toBe(1);
  });
});
