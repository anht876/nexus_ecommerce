import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { DomainEventDto } from '../projections/dto/domain-event.dto.js';
import { KpiProjectionService } from '../projections/kpi-projection.service.js';
import { StreamEventDto } from './dto/stream-event.dto.js';

export interface ConsumeEventResult {
  accepted: boolean;
  duplicate: boolean;
  applied: boolean;
  offset: number;
  committedOffset: number;
  isReversal?: boolean;
  reason?: string;
}

export interface ProjectionOffsetRow {
  consumer_group: string;
  topic_or_stream: string;
  partition_id: number;
  last_processed_offset: string | number;
  last_event_id: string | null;
  last_event_timestamp: Date | string | null;
  committed_at: Date | string;
}

export interface DailyMetricRow {
  metric_date: string;
  timezone: string;
  dimension_type: string;
  dimension_value: string;
  gmv_amount: string;
  paid_amount: string;
  refunded_amount: string;
  net_revenue_amount: string;
  order_count: number;
  order_status_counts: Record<string, number>;
  successful_payment_count: number;
  failed_payment_count: number;
  failed_payment_amount: string;
  refund_count: number;
  new_users_count: number;
  active_users_count: number;
  active_products_count: number;
  auction_count: number;
  bid_count: number;
  delivery_count: number;
  last_projected_at: Date | string;
  version: string | number;
}

@Injectable()
export class EventProjectionConsumerService {
  private readonly logger = new Logger(EventProjectionConsumerService.name);

  constructor(
    private readonly db: DataSource,
    private readonly kpiService: KpiProjectionService,
  ) {}

  /**
   * Consume a single stream event with AT_LEAST_ONCE atomic offset commit policy.
   * Both read-model updates (kpi_projections, daily_metrics) and offset tracking
   * are executed within a single database transaction.
   */
  async consumeEvent(streamEvent: StreamEventDto): Promise<ConsumeEventResult> {
    const consumerGroup =
      streamEvent.consumerGroup || 'reporting-projection-consumer';
    const topicOrStream = streamEvent.topicOrStream || 'domain-events-stream';
    const partitionId = streamEvent.partitionId ?? 0;
    const event = streamEvent.event;

    return this.db.transaction(async (manager: EntityManager) => {
      // 1. Fetch current offset checkpoint with row lock
      const offsetRows = (await manager.query(
        `SELECT * FROM reporting.projection_offsets
         WHERE consumer_group = $1 AND topic_or_stream = $2 AND partition_id = $3
         FOR UPDATE`,
        [consumerGroup, topicOrStream, partitionId],
      )) as ProjectionOffsetRow[];

      let currentOffset =
        offsetRows.length > 0 ? Number(offsetRows[0].last_processed_offset) : 0;

      // 2. Check Idempotency via processed_events table
      const existing = await manager.query(
        `SELECT event_id FROM reporting.processed_events WHERE event_id = $1`,
        [event.eventId],
      );

      if (existing.length > 0) {
        // Event already processed -> duplicate / replay
        await manager.query(
          `UPDATE reporting.freshness_monitoring
           SET duplicates_detected_count = duplicates_detected_count + 1
           WHERE projection_name = 'KPI_OVERALL'`,
        );
        this.logger.debug(
          `Discarded duplicate stream event: ${event.eventId} (stream offset: ${streamEvent.offset}, current offset: ${currentOffset})`,
        );
        return {
          accepted: true,
          duplicate: true,
          applied: false,
          offset: streamEvent.offset,
          committedOffset: currentOffset,
          reason: 'Duplicate event discarded by atomic idempotency policy',
        };
      }

      // 3. Process Projection Event
      const processResult = await this.kpiService.processEvent(event);

      // 4. Update Daily Metrics Read Model
      await this.updateDailyMetrics(manager, event);

      // 5. Update Consumer Offset atomically
      const newOffset = Math.max(currentOffset, streamEvent.offset);
      await manager.query(
        `INSERT INTO reporting.projection_offsets (
           consumer_group, topic_or_stream, partition_id,
           last_processed_offset, last_event_id, last_event_timestamp, committed_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (consumer_group, topic_or_stream, partition_id)
         DO UPDATE SET
           last_processed_offset = EXCLUDED.last_processed_offset,
           last_event_id = EXCLUDED.last_event_id,
           last_event_timestamp = EXCLUDED.last_event_timestamp,
           committed_at = NOW()`,
        [
          consumerGroup,
          topicOrStream,
          partitionId,
          newOffset,
          event.eventId,
          event.occurredAt,
        ],
      );

      return {
        accepted: true,
        duplicate: false,
        applied: processResult.applied,
        offset: streamEvent.offset,
        committedOffset: newOffset,
        isReversal: processResult.isReversal,
      };
    });
  }

  /**
   * Consume multiple stream events sequentially in atomic batches.
   */
  async consumeBatch(streamEvents: StreamEventDto[]): Promise<{
    total: number;
    applied: number;
    duplicates: number;
    latestOffset: number;
  }> {
    let applied = 0;
    let duplicates = 0;
    let latestOffset = 0;

    for (const item of streamEvents) {
      const result = await this.consumeEvent(item);
      if (result.applied) applied += 1;
      if (result.duplicate) duplicates += 1;
      latestOffset = Math.max(latestOffset, result.committedOffset);
    }

    return {
      total: streamEvents.length,
      applied,
      duplicates,
      latestOffset,
    };
  }

  /**
   * Get current projection offsets for consumer groups.
   */
  async getOffsets(consumerGroup?: string): Promise<ProjectionOffsetRow[]> {
    if (consumerGroup) {
      return (await this.db.query(
        `SELECT * FROM reporting.projection_offsets WHERE consumer_group = $1 ORDER BY partition_id ASC`,
        [consumerGroup],
      )) as ProjectionOffsetRow[];
    }
    return (await this.db.query(
      `SELECT * FROM reporting.projection_offsets ORDER BY consumer_group, partition_id ASC`,
    )) as ProjectionOffsetRow[];
  }

  /**
   * Simulate consumer restart by loading committed offsets from database.
   */
  async restartConsumer(
    consumerGroup: string = 'reporting-projection-consumer',
  ) {
    const offsets = await this.getOffsets(consumerGroup);
    const resumeOffset =
      offsets.length > 0 ? Number(offsets[0].last_processed_offset) : 0;
    this.logger.log(
      `Consumer [${consumerGroup}] restarted. Resuming from checkpoint offset: ${resumeOffset}`,
    );
    return {
      consumerGroup,
      status: 'RESTARTED',
      resumedOffset: resumeOffset,
      activeCheckpoints: offsets,
    };
  }

  /**
   * Replay rebuild: Resets read-models and replays all processed domain events from scratch.
   */
  async rebuildProjections(
    options: { resetOffsets?: boolean; consumerGroup?: string } = {},
  ) {
    return this.db.transaction(async (manager: EntityManager) => {
      this.logger.warn(
        'Replay rebuild initiated: resetting kpi_projections and daily_metrics...',
      );

      // 1. Truncate / clean read models (without touching event logs)
      await manager.query(`DELETE FROM reporting.kpi_projections`);
      await manager.query(`DELETE FROM reporting.daily_metrics`);

      // 2. Reset freshness monitoring
      await manager.query(
        `UPDATE reporting.freshness_monitoring
         SET last_event_id = NULL,
             last_event_type = NULL,
             last_event_timestamp = NULL,
             last_projected_at = NOW(),
             events_processed_count = 0,
             duplicates_detected_count = 0,
             reversals_processed_count = 0,
             status = 'SYNCING'
         WHERE projection_name = 'KPI_OVERALL'`,
      );

      // 3. Reset offsets if requested
      if (options.resetOffsets) {
        const group = options.consumerGroup || 'reporting-projection-consumer';
        await manager.query(
          `UPDATE reporting.projection_offsets
           SET last_processed_offset = 0, last_event_id = NULL, committed_at = NOW()
           WHERE consumer_group = $1`,
          [group],
        );
      }

      // 4. Fetch all historical events in causal order (occurred_at ASC)
      const historicalEvents = (await manager.query(
        `SELECT event_id as "eventId", event_type as "eventType",
                aggregate_id as "aggregateId", occurred_at as "occurredAt", payload
         FROM reporting.processed_events
         ORDER BY occurred_at ASC, processed_at ASC`,
      )) as DomainEventDto[];

      // 5. Replay events through projection service and daily metrics
      let replayedCount = 0;
      for (const evt of historicalEvents) {
        // In rebuild mode, bypass idempotency since we are recreating read-model from the existing event store
        const timezone = 'Asia/Ho_Chi_Minh';
        const currency = 'VND';
        const dateWindow = this.getDateWindowInTimezone(
          evt.occurredAt,
          timezone,
        );
        const windows = ['ALL_TIME', dateWindow];
        const dimensions = [{ type: 'OVERALL', value: 'ALL' }];

        if (evt.payload?.shopId) {
          dimensions.push({ type: 'SHOP', value: String(evt.payload.shopId) });
        }

        // Apply to kpi_projections
        for (const window of windows) {
          for (const dim of dimensions) {
            await (this.kpiService as any).applyEventToProjection(
              manager,
              evt,
              window,
              timezone,
              currency,
              dim.type,
              dim.value,
            );
          }
        }

        // Apply to daily_metrics
        await this.updateDailyMetrics(manager, evt);
        replayedCount += 1;
      }

      // 6. Update freshness back to FRESH
      await manager.query(
        `UPDATE reporting.freshness_monitoring
         SET events_processed_count = $1,
             status = 'FRESH',
             last_projected_at = NOW()
         WHERE projection_name = 'KPI_OVERALL'`,
        [replayedCount],
      );

      this.logger.log(
        `Replay rebuild completed successfully: replayed ${replayedCount} events.`,
      );

      return {
        status: 'COMPLETED',
        replayedEventsCount: replayedCount,
        readModelRestored: true,
      };
    });
  }

  /**
   * Helper to update daily_metrics read model row.
   */
  private async updateDailyMetrics(
    manager: EntityManager,
    event: DomainEventDto,
  ): Promise<void> {
    const timezone = 'Asia/Ho_Chi_Minh';
    const dateWindow = this.getDateWindowInTimezone(event.occurredAt, timezone);
    const dimensions = [{ type: 'OVERALL', value: 'ALL' }];

    if (event.payload?.shopId) {
      dimensions.push({ type: 'SHOP', value: String(event.payload.shopId) });
    }

    for (const dim of dimensions) {
      // Ensure row exists
      await manager.query(
        `INSERT INTO reporting.daily_metrics (
           metric_date, timezone, dimension_type, dimension_value, last_projected_at, version
         )
         VALUES ($1, $2, $3, $4, NOW(), 1)
         ON CONFLICT (metric_date, timezone, dimension_type, dimension_value) DO NOTHING`,
        [dateWindow, timezone, dim.type, dim.value],
      );

      const rows = (await manager.query(
        `SELECT * FROM reporting.daily_metrics
         WHERE metric_date = $1 AND timezone = $2 AND dimension_type = $3 AND dimension_value = $4
         FOR UPDATE`,
        [dateWindow, timezone, dim.type, dim.value],
      )) as DailyMetricRow[];

      const current = rows[0];
      if (!current) continue;

      let gmv = BigInt(current.gmv_amount);
      let paid = BigInt(current.paid_amount);
      let refunded = BigInt(current.refunded_amount);
      let netRevenue = BigInt(current.net_revenue_amount);
      let orderCount = current.order_count;
      const orderStatuses: Record<string, number> = {
        ...(current.order_status_counts ?? {}),
      };
      let successPayCount = current.successful_payment_count;
      let failedPayCount = current.failed_payment_count;
      let failedPayAmount = BigInt(current.failed_payment_amount);
      let refundCount = current.refund_count;
      let newUsers = current.new_users_count;
      let activeUsers = current.active_users_count;
      let activeProducts = current.active_products_count;
      let auctionCount = current.auction_count;
      let bidCount = current.bid_count;
      let deliveryCount = current.delivery_count;

      const p = event.payload ?? {};

      switch (event.eventType) {
        case 'commerce.order.created': {
          const amt = BigInt(p.totalAmount ?? p.amount ?? 0);
          gmv += amt;
          orderCount += 1;
          orderStatuses['PENDING_PAYMENT'] =
            (orderStatuses['PENDING_PAYMENT'] ?? 0) + 1;
          break;
        }
        case 'commerce.payment.succeeded': {
          const amt = BigInt(p.amount ?? 0);
          paid += amt;
          netRevenue += amt;
          successPayCount += 1;
          if (
            orderStatuses['PENDING_PAYMENT'] &&
            orderStatuses['PENDING_PAYMENT'] > 0
          ) {
            orderStatuses['PENDING_PAYMENT'] -= 1;
          }
          orderStatuses['PAID'] = (orderStatuses['PAID'] ?? 0) + 1;
          break;
        }
        case 'commerce.payment.failed': {
          const amt = BigInt(p.amount ?? 0);
          failedPayCount += 1;
          failedPayAmount += amt;
          break;
        }
        case 'commerce.refund.succeeded': {
          const amt = BigInt(p.amount ?? 0);
          refunded += amt;
          netRevenue = netRevenue >= amt ? netRevenue - amt : 0n;
          refundCount += 1;
          orderStatuses['REFUNDED'] = (orderStatuses['REFUNDED'] ?? 0) + 1;
          break;
        }
        case 'commerce.order.cancelled': {
          const amt = BigInt(p.totalAmount ?? p.amount ?? 0);
          if (
            orderStatuses['PENDING_PAYMENT'] &&
            orderStatuses['PENDING_PAYMENT'] > 0
          ) {
            orderStatuses['PENDING_PAYMENT'] -= 1;
            gmv = gmv >= amt ? gmv - amt : 0n;
          } else if (orderStatuses['PAID'] && orderStatuses['PAID'] > 0) {
            orderStatuses['PAID'] -= 1;
          }
          orderStatuses['CANCELLED'] = (orderStatuses['CANCELLED'] ?? 0) + 1;
          break;
        }
        case 'identity.user.registered': {
          newUsers += 1;
          activeUsers += 1;
          break;
        }
        case 'identity.user.activity': {
          activeUsers += 1;
          break;
        }
        case 'catalog.product.activated': {
          activeProducts += 1;
          break;
        }
        case 'auction.auction.created': {
          auctionCount += 1;
          break;
        }
        case 'auction.bid.placed': {
          bidCount += 1;
          break;
        }
        case 'fulfillment.delivery.updated': {
          deliveryCount += 1;
          break;
        }
      }

      await manager.query(
        `UPDATE reporting.daily_metrics
         SET gmv_amount = $1,
             paid_amount = $2,
             refunded_amount = $3,
             net_revenue_amount = $4,
             order_count = $5,
             order_status_counts = $6::jsonb,
             successful_payment_count = $7,
             failed_payment_count = $8,
             failed_payment_amount = $9,
             refund_count = $10,
             new_users_count = $11,
             active_users_count = $12,
             active_products_count = $13,
             auction_count = $14,
             bid_count = $15,
             delivery_count = $16,
             last_projected_at = NOW(),
             version = version + 1
         WHERE metric_date = $17 AND timezone = $18 AND dimension_type = $19 AND dimension_value = $20`,
        [
          gmv.toString(),
          paid.toString(),
          refunded.toString(),
          netRevenue.toString(),
          orderCount,
          JSON.stringify(orderStatuses),
          successPayCount,
          failedPayCount,
          failedPayAmount.toString(),
          refundCount,
          newUsers,
          activeUsers,
          activeProducts,
          auctionCount,
          bidCount,
          deliveryCount,
          dateWindow,
          timezone,
          dim.type,
          dim.value,
        ],
      );
    }
  }

  private async updateSellerDashboardReadModels(
    manager: EntityManager,
    event: DomainEventDto,
  ): Promise<void> {
    const payload = event.payload ?? {};
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (event.eventType === 'commerce.order.created') {
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, unknown>;
        if (typeof item.sellerId !== 'string') continue;
        await manager.query(
          `INSERT INTO reporting.seller_recent_orders (
             seller_id, order_id, order_number, buyer_name, amount, status, placed_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (seller_id, order_id) DO UPDATE SET
             order_number = EXCLUDED.order_number,
             amount = EXCLUDED.amount,
             status = EXCLUDED.status,
             updated_at = NOW()`,
          [
            item.sellerId,
            payload.orderId ?? event.aggregateId,
            payload.orderNumber ?? event.aggregateId,
            'Khách hàng',
            item.lineTotalAmount ?? '0',
            'PENDING_PAYMENT',
            event.occurredAt,
          ],
        );
        await manager.query(
          `INSERT INTO reporting.seller_product_sales (
             seller_id, sku_id, product_id, sku_code, product_name
           ) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (seller_id, sku_id) DO UPDATE SET
             sku_code = EXCLUDED.sku_code,
             product_name = EXCLUDED.product_name,
             updated_at = NOW()`,
          [
            item.sellerId,
            item.skuId,
            item.productId ?? null,
            item.skuCode ?? item.skuId,
            item.productName ?? 'Sản phẩm',
          ],
        );
      }
    }

    if (event.eventType === 'commerce.payment.succeeded') {
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, unknown>;
        if (typeof item.sellerId !== 'string') continue;
        await manager.query(
          `UPDATE reporting.seller_product_sales
           SET sold_quantity = sold_quantity + $3,
               revenue_amount = revenue_amount + $4,
               updated_at = NOW()
           WHERE seller_id = $1 AND sku_id = $2`,
          [
            item.sellerId,
            item.skuId,
            item.quantity ?? 0,
            item.lineTotalAmount ?? '0',
          ],
        );
      }
    }
  }

  private getDateWindowInTimezone(
    isoDateString: string,
    timezone: string,
  ): string {
    const date = new Date(isoDateString);
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(date);
  }
}
