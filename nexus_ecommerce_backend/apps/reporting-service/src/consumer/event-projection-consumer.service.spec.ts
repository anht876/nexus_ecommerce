import { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainEventDto } from '../projections/dto/domain-event.dto.js';
import { KpiProjectionService } from '../projections/kpi-projection.service.js';
import { StreamEventDto } from './dto/stream-event.dto.js';
import {
  DailyMetricRow,
  EventProjectionConsumerService,
  ProjectionOffsetRow,
} from './event-projection-consumer.service.js';

interface TestDbState {
  processedEvents: Map<string, any>;
  projectionOffsets: Map<string, ProjectionOffsetRow>;
  dailyMetrics: Map<string, DailyMetricRow>;
  freshness: any;
}

function createConsumerMockDb(): {
  dataSource: DataSource;
  state: TestDbState;
} {
  const state: TestDbState = {
    processedEvents: new Map<string, any>(),
    projectionOffsets: new Map<string, ProjectionOffsetRow>(),
    dailyMetrics: new Map<string, DailyMetricRow>(),
    freshness: {
      projection_name: 'KPI_OVERALL',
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
    // 1. Projection offsets lookup
    if (sql.includes('SELECT * FROM reporting.projection_offsets')) {
      if (params.length >= 3) {
        const [cg, topic, part] = params;
        const key = `${cg}_${topic}_${part}`;
        const row = state.projectionOffsets.get(key);
        return row ? [{ ...row }] : [];
      }
      return Array.from(state.projectionOffsets.values()).map((r) => ({
        ...r,
      }));
    }

    // 2. Processed events lookup
    if (
      sql.includes(
        'SELECT event_id FROM reporting.processed_events WHERE event_id = $1',
      )
    ) {
      const eventId = params[0];
      if (state.processedEvents.has(eventId)) {
        return [{ event_id: eventId }];
      }
      return [];
    }

    // 3. Processed events full fetch for rebuild
    if (sql.includes('FROM reporting.processed_events')) {
      const events = Array.from(state.processedEvents.values());
      return events.sort(
        (a, b) =>
          new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
      );
    }

    // 4. Update duplicates detected
    if (
      sql.includes('duplicates_detected_count = duplicates_detected_count + 1')
    ) {
      state.freshness.duplicates_detected_count =
        Number(state.freshness.duplicates_detected_count) + 1;
      return [];
    }

    // 5. Insert / Upsert projection_offsets
    if (sql.includes('INSERT INTO reporting.projection_offsets')) {
      const [cg, topic, part, offset, lastEventId, lastEventTs] = params;
      const key = `${cg}_${topic}_${part}`;
      const row: ProjectionOffsetRow = {
        consumer_group: cg,
        topic_or_stream: topic,
        partition_id: part,
        last_processed_offset: offset,
        last_event_id: lastEventId,
        last_event_timestamp: lastEventTs,
        committed_at: new Date().toISOString(),
      };
      state.projectionOffsets.set(key, row);
      return [];
    }

    // 6. Daily metrics insert on conflict do nothing
    if (sql.includes('INSERT INTO reporting.daily_metrics')) {
      const [metricDate, timezone, dimType, dimVal] = params;
      const key = `${metricDate}_${timezone}_${dimType}_${dimVal}`;
      if (!state.dailyMetrics.has(key)) {
        const row: DailyMetricRow = {
          metric_date: metricDate,
          timezone,
          dimension_type: dimType,
          dimension_value: dimVal,
          gmv_amount: '0',
          paid_amount: '0',
          refunded_amount: '0',
          net_revenue_amount: '0',
          order_count: 0,
          order_status_counts: {},
          successful_payment_count: 0,
          failed_payment_count: 0,
          failed_payment_amount: '0',
          refund_count: 0,
          new_users_count: 0,
          active_users_count: 0,
          active_products_count: 0,
          auction_count: 0,
          bid_count: 0,
          delivery_count: 0,
          last_projected_at: new Date().toISOString(),
          version: 1,
        };
        state.dailyMetrics.set(key, row);
      }
      return [];
    }

    // 7. Daily metrics select for update
    if (sql.includes('SELECT * FROM reporting.daily_metrics')) {
      const [metricDate, timezone, dimType, dimVal] = params;
      const key = `${metricDate}_${timezone}_${dimType}_${dimVal}`;
      const row = state.dailyMetrics.get(key);
      return row ? [{ ...row }] : [];
    }

    // 8. Daily metrics update
    if (sql.includes('UPDATE reporting.daily_metrics')) {
      const [
        gmv,
        paid,
        refunded,
        netRev,
        orderCount,
        orderStatuses,
        successPay,
        failedPay,
        failedPayAmt,
        refCount,
        newUsers,
        activeUsers,
        activeProd,
        aucCount,
        bidCount,
        delCount,
        metricDate,
        timezone,
        dimType,
        dimVal,
      ] = params;
      const key = `${metricDate}_${timezone}_${dimType}_${dimVal}`;
      const existing = state.dailyMetrics.get(key);
      if (existing) {
        existing.gmv_amount = gmv;
        existing.paid_amount = paid;
        existing.refunded_amount = refunded;
        existing.net_revenue_amount = netRev;
        existing.order_count = orderCount;
        existing.order_status_counts = JSON.parse(orderStatuses);
        existing.successful_payment_count = successPay;
        existing.failed_payment_count = failedPay;
        existing.failed_payment_amount = failedPayAmt;
        existing.refund_count = refCount;
        existing.new_users_count = newUsers;
        existing.active_users_count = activeUsers;
        existing.active_products_count = activeProd;
        existing.auction_count = aucCount;
        existing.bid_count = bidCount;
        existing.delivery_count = delCount;
        existing.version = Number(existing.version) + 1;
        state.dailyMetrics.set(key, { ...existing });
      }
      return [];
    }

    // 9. Rebuild queries
    if (sql.includes('DELETE FROM reporting.kpi_projections')) {
      return [];
    }
    if (sql.includes('DELETE FROM reporting.daily_metrics')) {
      state.dailyMetrics.clear();
      return [];
    }
    if (sql.includes('UPDATE reporting.freshness_monitoring')) {
      return [];
    }
    if (sql.includes('UPDATE reporting.projection_offsets')) {
      const [group] = params;
      for (const [key, val] of state.projectionOffsets.entries()) {
        if (val.consumer_group === group) {
          val.last_processed_offset = 0;
          state.projectionOffsets.set(key, { ...val });
        }
      }
      return [];
    }

    return [];
  };

  const manager = { query: handleQuery } as unknown as EntityManager;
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

describe('EventProjectionConsumerService (NEX-REP-01)', () => {
  let consumerService: EventProjectionConsumerService;
  let mockDb: { dataSource: DataSource; state: TestDbState };
  let mockKpiService: KpiProjectionService;

  beforeEach(() => {
    mockDb = createConsumerMockDb();

    mockKpiService = {
      processEvent: vi.fn(async (evt: DomainEventDto) => {
        // Record in processedEvents map
        mockDb.state.processedEvents.set(evt.eventId, evt);
        const isReversal =
          evt.eventType === 'commerce.payment.failed' ||
          evt.eventType === 'commerce.refund.succeeded' ||
          evt.eventType === 'commerce.order.cancelled';
        return {
          accepted: true,
          duplicate: false,
          applied: true,
          isReversal,
        };
      }),
      applyEventToProjection: vi.fn(async () => undefined),
    } as unknown as KpiProjectionService;

    consumerService = new EventProjectionConsumerService(
      mockDb.dataSource,
      mockKpiService,
    );
  });

  describe('Atomic Event Consumption & Offset Management', () => {
    it('consumes event and commits offset atomically', async () => {
      const streamEvent: StreamEventDto = {
        consumerGroup: 'reporting-projection-consumer',
        topicOrStream: 'domain-events-stream',
        partitionId: 0,
        offset: 101,
        event: {
          eventId: 'evt-order-101',
          eventType: 'commerce.order.created',
          aggregateId: 'ord-101',
          occurredAt: '2026-10-22T09:00:00.000Z',
          payload: {
            orderId: 'ord-101',
            totalAmount: '500000',
            currencyCode: 'VND',
          },
        },
      };

      const result = await consumerService.consumeEvent(streamEvent);

      expect(result.accepted).toBe(true);
      expect(result.duplicate).toBe(false);
      expect(result.applied).toBe(true);
      expect(result.committedOffset).toBe(101);

      // Verify offset committed in DB
      const offsets = await consumerService.getOffsets(
        'reporting-projection-consumer',
      );
      expect(offsets).toHaveLength(1);
      expect(offsets[0].last_processed_offset).toBe(101);
      expect(offsets[0].last_event_id).toBe('evt-order-101');

      // Verify daily metrics updated
      const dailyKey = '2026-10-22_Asia/Ho_Chi_Minh_OVERALL_ALL';
      const metric = mockDb.state.dailyMetrics.get(dailyKey);
      expect(metric).toBeDefined();
      expect(metric?.order_count).toBe(1);
      expect(metric?.gmv_amount).toBe('500000');
    });
  });

  describe('Duplicate Event Handling & Idempotency', () => {
    it('discards duplicate events and does not advance offsets or mutate metrics', async () => {
      const streamEvent: StreamEventDto = {
        consumerGroup: 'reporting-projection-consumer',
        topicOrStream: 'domain-events-stream',
        partitionId: 0,
        offset: 105,
        event: {
          eventId: 'evt-pay-105',
          eventType: 'commerce.payment.succeeded',
          aggregateId: 'ord-105',
          occurredAt: '2026-10-22T09:10:00.000Z',
          payload: {
            orderId: 'ord-105',
            amount: '300000',
            currencyCode: 'VND',
          },
        },
      };

      // 1st consumption: applied
      const first = await consumerService.consumeEvent(streamEvent);
      expect(first.applied).toBe(true);
      expect(first.committedOffset).toBe(105);

      // 2nd consumption (Replay): must be discarded
      const second = await consumerService.consumeEvent(streamEvent);
      expect(second.accepted).toBe(true);
      expect(second.duplicate).toBe(true);
      expect(second.applied).toBe(false);
      expect(second.committedOffset).toBe(105);

      // Verify freshness monitoring tracked the duplicate
      expect(mockDb.state.freshness.duplicates_detected_count).toBe(1);

      // Verify metrics did not duplicate
      const metric = mockDb.state.dailyMetrics.get(
        '2026-10-22_Asia/Ho_Chi_Minh_OVERALL_ALL',
      );
      expect(metric?.paid_amount).toBe('300000'); // not 600,000
    });
  });

  describe('Out-of-Order Event Handling', () => {
    it('handles out-of-order events gracefully without data corruption', async () => {
      // Event 2 (Payment) arrives before Event 1 (Order Created)
      const payEvent: StreamEventDto = {
        consumerGroup: 'reporting-projection-consumer',
        topicOrStream: 'domain-events-stream',
        partitionId: 0,
        offset: 202,
        event: {
          eventId: 'evt-ooo-pay',
          eventType: 'commerce.payment.succeeded',
          aggregateId: 'ord-ooo',
          occurredAt: '2026-10-22T10:05:00.000Z',
          payload: {
            orderId: 'ord-ooo',
            amount: '750000',
            currencyCode: 'VND',
          },
        },
      };

      const orderEvent: StreamEventDto = {
        consumerGroup: 'reporting-projection-consumer',
        topicOrStream: 'domain-events-stream',
        partitionId: 0,
        offset: 201, // lower offset received later
        event: {
          eventId: 'evt-ooo-ord',
          eventType: 'commerce.order.created',
          aggregateId: 'ord-ooo',
          occurredAt: '2026-10-22T10:00:00.000Z',
          payload: {
            orderId: 'ord-ooo',
            totalAmount: '750000',
            currencyCode: 'VND',
          },
        },
      };

      const resPay = await consumerService.consumeEvent(payEvent);
      expect(resPay.committedOffset).toBe(202);

      const resOrd = await consumerService.consumeEvent(orderEvent);
      // Offset must remain at highest watermark (202)
      expect(resOrd.committedOffset).toBe(202);

      // Both events applied cleanly
      expect(resPay.applied).toBe(true);
      expect(resOrd.applied).toBe(true);

      const metric = mockDb.state.dailyMetrics.get(
        '2026-10-22_Asia/Ho_Chi_Minh_OVERALL_ALL',
      );
      expect(metric?.gmv_amount).toBe('750000');
      expect(metric?.paid_amount).toBe('750000');
      expect(metric?.net_revenue_amount).toBe('750000');
    });
  });

  describe('Consumer Restart & Checkpoint Resumption', () => {
    it('resumes from committed checkpoint offset upon consumer restart', async () => {
      // Consume up to offset 310
      await consumerService.consumeEvent({
        consumerGroup: 'reporting-projection-consumer',
        topicOrStream: 'domain-events-stream',
        partitionId: 0,
        offset: 310,
        event: {
          eventId: 'evt-res-1',
          eventType: 'identity.user.registered',
          aggregateId: 'usr-1',
          occurredAt: '2026-10-22T11:00:00.000Z',
          payload: { userId: 'usr-1' },
        },
      });

      // Simulate consumer crash & restart
      const restartResult = await consumerService.restartConsumer(
        'reporting-projection-consumer',
      );

      expect(restartResult.status).toBe('RESTARTED');
      expect(restartResult.resumedOffset).toBe(310);

      // Consume next event at offset 311 seamlessly
      const nextResult = await consumerService.consumeEvent({
        consumerGroup: 'reporting-projection-consumer',
        topicOrStream: 'domain-events-stream',
        partitionId: 0,
        offset: 311,
        event: {
          eventId: 'evt-res-2',
          eventType: 'catalog.product.activated',
          aggregateId: 'prod-1',
          occurredAt: '2026-10-22T11:05:00.000Z',
          payload: { productId: 'prod-1' },
        },
      });

      expect(nextResult.applied).toBe(true);
      expect(nextResult.committedOffset).toBe(311);
    });
  });

  describe('Replay Rebuild', () => {
    it('rebuilds read models from historical event log from scratch', async () => {
      // Populate 3 events
      const events: StreamEventDto[] = [
        {
          offset: 1,
          event: {
            eventId: 'evt-reb-1',
            eventType: 'commerce.order.created',
            aggregateId: 'ord-1',
            occurredAt: '2026-10-22T08:00:00.000Z',
            payload: {
              orderId: 'ord-1',
              totalAmount: '1000000',
              currencyCode: 'VND',
            },
          },
        },
        {
          offset: 2,
          event: {
            eventId: 'evt-reb-2',
            eventType: 'commerce.payment.succeeded',
            aggregateId: 'ord-1',
            occurredAt: '2026-10-22T08:05:00.000Z',
            payload: {
              orderId: 'ord-1',
              amount: '1000000',
              currencyCode: 'VND',
            },
          },
        },
        {
          offset: 3,
          event: {
            eventId: 'evt-reb-3',
            eventType: 'commerce.refund.succeeded',
            aggregateId: 'ord-1',
            occurredAt: '2026-10-22T08:30:00.000Z',
            payload: {
              orderId: 'ord-1',
              amount: '200000',
              currencyCode: 'VND',
            },
          },
        },
      ];

      await consumerService.consumeBatch(events);

      // Trigger replay rebuild
      const rebuildResult = await consumerService.rebuildProjections({
        resetOffsets: true,
        consumerGroup: 'reporting-projection-consumer',
      });

      expect(rebuildResult.status).toBe('COMPLETED');
      expect(rebuildResult.replayedEventsCount).toBe(3);
      expect(rebuildResult.readModelRestored).toBe(true);

      // Verify reconstructed daily metric
      const metric = mockDb.state.dailyMetrics.get(
        '2026-10-22_Asia/Ho_Chi_Minh_OVERALL_ALL',
      );
      expect(metric).toBeDefined();
      expect(metric?.paid_amount).toBe('1000000');
      expect(metric?.refunded_amount).toBe('200000');
      expect(metric?.net_revenue_amount).toBe('800000');
    });
  });
});
