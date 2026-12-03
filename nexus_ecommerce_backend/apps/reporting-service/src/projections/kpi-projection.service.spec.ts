import { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it } from 'vitest';
import { DomainEventDto } from './dto/domain-event.dto.js';
import {
  fixtureDomainEvents,
  fixtureDuplicateEvents,
} from './fixtures/kpi-events.fixture.js';
import {
  FreshnessMonitoringRow,
  KpiProjectionRow,
  KpiProjectionService,
} from './kpi-projection.service.js';

interface InMemoryDbState {
  processedEvents: Set<string>;
  kpiProjections: Map<string, KpiProjectionRow>;
  freshness: FreshnessMonitoringRow;
}

function createMockDataSource(): {
  dataSource: DataSource;
  state: InMemoryDbState;
} {
  const state: InMemoryDbState = {
    processedEvents: new Set<string>(),
    kpiProjections: new Map<string, KpiProjectionRow>(),
    freshness: {
      projection_name: 'KPI_OVERALL',
      last_event_id: null,
      last_event_type: null,
      last_event_timestamp: null,
      last_projected_at: new Date().toISOString(),
      events_processed_count: 0,
      duplicates_detected_count: 0,
      reversals_processed_count: 0,
      status: 'FRESH',
    },
  };

  const handleQuery = async (
    sql: string,
    params: any[] = [],
  ): Promise<any[]> => {
    // 1. Processed events check
    if (sql.includes('SELECT event_id FROM reporting.processed_events')) {
      const eventId = params[0];
      if (state.processedEvents.has(eventId)) {
        return [{ event_id: eventId }];
      }
      return [];
    }

    // 2. Insert into processed_events
    if (sql.includes('INSERT INTO reporting.processed_events')) {
      const eventId = params[0];
      state.processedEvents.add(eventId);
      return [];
    }

    // 3. Update duplicates_detected_count
    if (
      sql.includes('duplicates_detected_count = duplicates_detected_count + 1')
    ) {
      state.freshness.duplicates_detected_count =
        Number(state.freshness.duplicates_detected_count) + 1;
      return [];
    }

    // 4. Select kpi_projections
    if (sql.includes('SELECT * FROM reporting.kpi_projections')) {
      const [dateWindow, timezone, currency, dimType, dimVal] = params;
      const key = `${dateWindow}_${timezone}_${currency}_${dimType}_${dimVal}`;
      const row = state.kpiProjections.get(key);
      return row ? [row] : [];
    }

    // 5. Insert new kpi_projection row
    if (sql.includes('INSERT INTO reporting.kpi_projections')) {
      const [id, dateWindow, timezone, currency, dimType, dimVal] = params;
      const key = `${dateWindow}_${timezone}_${currency}_${dimType}_${dimVal}`;
      if (!state.kpiProjections.has(key)) {
        const newRow: KpiProjectionRow = {
          id,
          date_window: dateWindow,
          timezone,
          currency,
          dimension_type: dimType,
          dimension_value: dimVal,
          gmv_amount: '0',
          paid_amount: '0',
          refunded_amount: '0',
          net_revenue_amount: '0',
          order_count: 0,
          order_status_counts: {},
          payment_success_count: 0,
          payment_failed_count: 0,
          payment_failed_amount: '0',
          refund_count: 0,
          new_users_count: 0,
          active_users_count: 0,
          active_users_list: [],
          active_products_count: 0,
          active_products_list: [],
          auction_count: 0,
          bid_count: 0,
          bid_volume_amount: '0',
          highest_bid_amount: '0',
          delivery_count: 0,
          delivery_status_counts: {},
          last_event_id: null,
          last_event_timestamp: null,
          last_projected_at: new Date().toISOString(),
          version: 1,
        };
        state.kpiProjections.set(key, newRow);
      }
      return [];
    }

    // 6. Update kpi_projections
    if (sql.includes('UPDATE reporting.kpi_projections')) {
      const id = params[23]; // id is the 24th parameter
      for (const [key, row] of state.kpiProjections.entries()) {
        if (row.id === id) {
          row.gmv_amount = params[0];
          row.paid_amount = params[1];
          row.refunded_amount = params[2];
          row.net_revenue_amount = params[3];
          row.order_count = params[4];
          row.order_status_counts = JSON.parse(params[5]);
          row.payment_success_count = params[6];
          row.payment_failed_count = params[7];
          row.payment_failed_amount = params[8];
          row.refund_count = params[9];
          row.new_users_count = params[10];
          row.active_users_count = params[11];
          row.active_users_list = JSON.parse(params[12]);
          row.active_products_count = params[13];
          row.active_products_list = JSON.parse(params[14]);
          row.auction_count = params[15];
          row.bid_count = params[16];
          row.bid_volume_amount = params[17];
          row.highest_bid_amount = params[18];
          row.delivery_count = params[19];
          row.delivery_status_counts = JSON.parse(params[20]);
          row.last_event_id = params[21];
          row.last_event_timestamp = params[22];
          row.last_projected_at = new Date().toISOString();
          row.version = Number(row.version) + 1;
          state.kpiProjections.set(key, row);
          break;
        }
      }
      return [];
    }

    // 7. Update freshness_monitoring
    if (sql.includes('UPDATE reporting.freshness_monitoring')) {
      const [eventId, eventType, occurredAt, reversalsDelta, status] = params;
      state.freshness.last_event_id = eventId;
      state.freshness.last_event_type = eventType;
      state.freshness.last_event_timestamp = occurredAt;
      state.freshness.last_projected_at = new Date().toISOString();
      state.freshness.events_processed_count =
        Number(state.freshness.events_processed_count) + 1;
      state.freshness.reversals_processed_count =
        Number(state.freshness.reversals_processed_count) + reversalsDelta;
      state.freshness.status = status;
      return [];
    }

    // 8. Select freshness_monitoring
    if (sql.includes('SELECT * FROM reporting.freshness_monitoring')) {
      return [state.freshness];
    }

    return [];
  };

  const manager = {
    query: handleQuery,
  } as unknown as EntityManager;

  const dataSource = {
    query: handleQuery,
    transaction: async <T>(
      callback: (mgr: EntityManager) => Promise<T>,
    ): Promise<T> => {
      return callback(manager);
    },
  } as unknown as DataSource;

  return { dataSource, state };
}

describe('KpiProjectionService & Freshness Monitoring (NEX-REP-02)', () => {
  let service: KpiProjectionService;
  let state: InMemoryDbState;

  beforeEach(() => {
    const mock = createMockDataSource();
    state = mock.state;
    service = new KpiProjectionService(mock.dataSource);
  });

  describe('Domain Event Ingestion & Full KPI Projections', () => {
    it('accurately aggregates all domain events into KPI projections', async () => {
      const batchResult = await service.processBatch(fixtureDomainEvents);

      expect(batchResult.total).toBe(fixtureDomainEvents.length);
      expect(batchResult.applied).toBe(fixtureDomainEvents.length);
      expect(batchResult.duplicates).toBe(0);
      expect(batchResult.reversals).toBe(3); // payment.failed, refund.succeeded, order.cancelled

      const kpiReport = await service.getKpiSummary({
        window: 'ALL_TIME',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        dimensionType: 'OVERALL',
        dimensionValue: 'ALL',
      });

      const metrics = kpiReport.metrics;

      // Financial & Revenue verification
      // Orders: ord-001(1.2M), ord-002(450k), ord-003(800k), ord-004(500k - cancelled)
      // Initial GMV = 2.95M, ord-004 cancelled in PENDING_PAYMENT reconciles 500k -> 2.45M
      expect(metrics.gmvAmount).toBe('2450000');
      // Paid amounts: ord-001 (1.2M) + ord-003 (800k) = 2,000,000 VND
      expect(metrics.paidAmount).toBe('2000000');
      // Refunded amounts: ord-003 (300,000 VND)
      expect(metrics.refundedAmount).toBe('300000');
      // Net revenue: paid (2,000,000) - refunded (300,000) = 1,700,000 VND
      expect(metrics.netRevenueAmount).toBe('1700000');

      // Order counts & status breakdown
      expect(metrics.orderCount).toBe(4);
      expect(metrics.orderStatusCounts).toEqual({
        PENDING_PAYMENT: 1, // ord-002
        PAID: 2, // ord-001, ord-003
        REFUNDED: 1, // ord-003
        CANCELLED: 1, // ord-004
      });

      // Payments & Failures
      expect(metrics.payments.successCount).toBe(2);
      expect(metrics.payments.failedCount).toBe(1);
      expect(metrics.payments.failedAmount).toBe('450000');

      // Refunds
      expect(metrics.refunds.count).toBe(1);
      expect(metrics.refunds.amount).toBe('300000');

      // Users
      expect(metrics.users.newUsersCount).toBe(2);
      expect(metrics.users.activeUsersCount).toBe(2);

      // Active Products
      expect(metrics.products.activeProductsCount).toBe(2);

      // Auctions & Bids
      expect(metrics.auctions.auctionCount).toBe(1);
      expect(metrics.auctions.bidCount).toBe(2);
      expect(metrics.auctions.bidVolumeAmount).toBe('3500000'); // 1.5M + 2.0M
      expect(metrics.auctions.highestBidAmount).toBe('2000000');

      // Deliveries
      expect(metrics.deliveries.deliveryCount).toBe(2);
      expect(metrics.deliveries.deliveryStatusCounts).toEqual({
        IN_TRANSIT: 1,
        DELIVERED: 1,
      });
    });

    it('aggregates shop-specific dimension projections independently', async () => {
      await service.processBatch(fixtureDomainEvents);

      const shopReport = await service.getKpiSummary({
        window: 'ALL_TIME',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        dimensionType: 'SHOP',
        dimensionValue: 'shop-tech-store',
      });

      // Shop Tech Store had ord-001 (1.2M), ord-002 (450k), ord-003 (800k)
      // All 3 were created in shop-tech-store; ord-004 was in shop-apparel
      expect(shopReport.metrics.orderCount).toBe(3);
      expect(shopReport.metrics.paidAmount).toBe('2000000');
      expect(shopReport.metrics.refundedAmount).toBe('300000');
      expect(shopReport.metrics.netRevenueAmount).toBe('1700000');
    });

    it('supports DAILY date window filtering', async () => {
      await service.processBatch(fixtureDomainEvents);

      const dailyReport = await service.getKpiSummary({
        window: 'DAILY',
        date: '2026-10-22',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        dimensionType: 'OVERALL',
        dimensionValue: 'ALL',
      });

      expect(dailyReport.query.dateWindow).toBe('2026-10-22');
      expect(dailyReport.metrics.orderCount).toBe(4);
      expect(dailyReport.metrics.paidAmount).toBe('2000000');
    });
  });

  describe('Idempotency & Replay Protection', () => {
    it('discards duplicate events and prevents metric double counting', async () => {
      // First pass
      await service.processBatch(fixtureDomainEvents);

      const baseline = await service.getKpiSummary({
        window: 'ALL_TIME',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
      });

      // Replay duplicate payment and refund events
      for (const dup of fixtureDuplicateEvents) {
        const result = await service.processEvent(dup);
        expect(result.accepted).toBe(true);
        expect(result.duplicate).toBe(true);
        expect(result.applied).toBe(false);
      }

      // Recheck metrics: must remain exactly identical to baseline
      const afterReplay = await service.getKpiSummary({
        window: 'ALL_TIME',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
      });

      expect(afterReplay.metrics.paidAmount).toBe(baseline.metrics.paidAmount);
      expect(afterReplay.metrics.refundedAmount).toBe(
        baseline.metrics.refundedAmount,
      );
      expect(afterReplay.metrics.netRevenueAmount).toBe(
        baseline.metrics.netRevenueAmount,
      );

      // Freshness monitoring must reflect duplicates detected
      const freshness = await service.getFreshnessStatus();
      expect(Number(freshness.duplicatesDetectedCount)).toBe(
        fixtureDuplicateEvents.length,
      );
    });
  });

  describe('Reversal Events Handling', () => {
    it('handles payment failure as a reversal without inflating paid revenue', async () => {
      const orderEvt: DomainEventDto = {
        eventId: 'rev-test-ord-01',
        eventType: 'commerce.order.created',
        aggregateId: 'rev-ord-01',
        occurredAt: '2026-10-22T12:00:00.000Z',
        payload: {
          orderId: 'rev-ord-01',
          totalAmount: '500000',
          currencyCode: 'VND',
        },
      };
      const failedPayEvt: DomainEventDto = {
        eventId: 'rev-test-pay-01',
        eventType: 'commerce.payment.failed',
        aggregateId: 'rev-ord-01',
        occurredAt: '2026-10-22T12:05:00.000Z',
        payload: {
          orderId: 'rev-ord-01',
          amount: '500000',
          currencyCode: 'VND',
        },
      };

      await service.processEvent(orderEvt);
      const res = await service.processEvent(failedPayEvt);

      expect(res.isReversal).toBe(true);

      const report = await service.getKpiSummary({ window: 'ALL_TIME' });
      expect(report.metrics.paidAmount).toBe('0');
      expect(report.metrics.payments.failedCount).toBe(1);
      expect(report.metrics.payments.failedAmount).toBe('500000');
    });

    it('handles refund reversal by reducing net revenue and tracking refund totals', async () => {
      const orderEvt: DomainEventDto = {
        eventId: 'rev-test-ord-02',
        eventType: 'commerce.order.created',
        aggregateId: 'rev-ord-02',
        occurredAt: '2026-10-22T12:10:00.000Z',
        payload: {
          orderId: 'rev-ord-02',
          totalAmount: '1000000',
          currencyCode: 'VND',
        },
      };
      const payEvt: DomainEventDto = {
        eventId: 'rev-test-pay-02',
        eventType: 'commerce.payment.succeeded',
        aggregateId: 'rev-ord-02',
        occurredAt: '2026-10-22T12:15:00.000Z',
        payload: {
          orderId: 'rev-ord-02',
          amount: '1000000',
          currencyCode: 'VND',
        },
      };
      const refundEvt: DomainEventDto = {
        eventId: 'rev-test-ref-02',
        eventType: 'commerce.refund.succeeded',
        aggregateId: 'rev-ord-02',
        occurredAt: '2026-10-22T12:30:00.000Z',
        payload: {
          orderId: 'rev-ord-02',
          amount: '400000',
          currencyCode: 'VND',
        },
      };

      await service.processEvent(orderEvt);
      await service.processEvent(payEvt);
      const refResult = await service.processEvent(refundEvt);

      expect(refResult.isReversal).toBe(true);

      const report = await service.getKpiSummary({ window: 'ALL_TIME' });
      expect(report.metrics.paidAmount).toBe('1000000');
      expect(report.metrics.refundedAmount).toBe('400000');
      expect(report.metrics.netRevenueAmount).toBe('600000'); // 1M - 400k
      expect(report.metrics.refunds.count).toBe(1);
    });

    it('handles order cancellation by updating status and reconciling unfulfilled GMV', async () => {
      const orderEvt: DomainEventDto = {
        eventId: 'rev-test-ord-03',
        eventType: 'commerce.order.created',
        aggregateId: 'rev-ord-03',
        occurredAt: '2026-10-22T13:00:00.000Z',
        payload: {
          orderId: 'rev-ord-03',
          totalAmount: '350000',
          currencyCode: 'VND',
        },
      };
      const cancelEvt: DomainEventDto = {
        eventId: 'rev-test-can-03',
        eventType: 'commerce.order.cancelled',
        aggregateId: 'rev-ord-03',
        occurredAt: '2026-10-22T13:05:00.000Z',
        payload: {
          orderId: 'rev-ord-03',
          totalAmount: '350000',
          currencyCode: 'VND',
        },
      };

      await service.processEvent(orderEvt);
      const canResult = await service.processEvent(cancelEvt);

      expect(canResult.isReversal).toBe(true);

      const report = await service.getKpiSummary({ window: 'ALL_TIME' });
      expect(report.metrics.gmvAmount).toBe('0'); // 350k - 350k
      expect(report.metrics.orderStatusCounts['CANCELLED']).toBe(1);
    });
  });

  describe('Freshness Monitoring & Eventual Consistency SLA', () => {
    it('returns freshness metrics, lag in seconds, and eventual consistency SLA statement', async () => {
      const freshEvents = fixtureDomainEvents.map((evt) => ({
        ...evt,
        occurredAt: new Date().toISOString(),
      }));
      await service.processBatch(freshEvents);

      const freshness = await service.getFreshnessStatus();

      expect(freshness.projectionName).toBe('KPI_OVERALL');
      expect(freshness.lastEventId).toBeDefined();
      expect(freshness.lastEventType).toBeDefined();
      expect(freshness.lastEventTimestamp).toBeDefined();
      expect(freshness.lastProjectedAt).toBeDefined();
      expect(typeof freshness.lagSeconds).toBe('number');
      expect(freshness.status).toBe('FRESH');
      expect(Number(freshness.eventsProcessedCount)).toBe(
        fixtureDomainEvents.length,
      );
      expect(freshness.eventualConsistencySla).toContain('5s');
    });
  });
});
