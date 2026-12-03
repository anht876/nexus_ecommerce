import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { DomainEventDto } from './dto/domain-event.dto.js';
import { KpiQueryDto } from './dto/kpi-query.dto.js';

export interface ProcessEventResult {
  accepted: boolean;
  duplicate: boolean;
  applied: boolean;
  reason?: string;
  isReversal?: boolean;
}

export interface KpiProjectionRow {
  id: string;
  date_window: string;
  timezone: string;
  currency: string;
  dimension_type: string;
  dimension_value: string;
  gmv_amount: string;
  paid_amount: string;
  refunded_amount: string;
  net_revenue_amount: string;
  order_count: number;
  order_status_counts: Record<string, number>;
  payment_success_count: number;
  payment_failed_count: number;
  payment_failed_amount: string;
  refund_count: number;
  new_users_count: number;
  active_users_count: number;
  active_users_list: string[];
  active_products_count: number;
  active_products_list: string[];
  auction_count: number;
  bid_count: number;
  bid_volume_amount: string;
  highest_bid_amount: string;
  delivery_count: number;
  delivery_status_counts: Record<string, number>;
  last_event_id: string | null;
  last_event_timestamp: Date | string | null;
  last_projected_at: Date | string;
  version: string | number;
}

export interface FreshnessMonitoringRow {
  projection_name: string;
  last_event_id: string | null;
  last_event_type: string | null;
  last_event_timestamp: Date | string | null;
  last_projected_at: Date | string;
  events_processed_count: string | number;
  duplicates_detected_count: string | number;
  reversals_processed_count: string | number;
  status: 'FRESH' | 'SYNCING' | 'STALE' | 'DEGRADED';
}

@Injectable()
export class KpiProjectionService {
  private readonly logger = new Logger(KpiProjectionService.name);

  constructor(private readonly db: DataSource) {}

  async processEvent(event: DomainEventDto): Promise<ProcessEventResult> {
    return this.db.transaction(async (manager: EntityManager) => {
      // 1. Idempotency & Deduplication Check
      const existing = await manager.query(
        `SELECT event_id FROM reporting.processed_events WHERE event_id = $1`,
        [event.eventId],
      );

      if (existing.length > 0) {
        await manager.query(
          `UPDATE reporting.freshness_monitoring
           SET duplicates_detected_count = duplicates_detected_count + 1
           WHERE projection_name = 'KPI_OVERALL'`,
        );
        return {
          accepted: true,
          duplicate: true,
          applied: false,
          reason: 'Duplicate event discarded by idempotency guard',
        };
      }

      // Record event in processed_events
      await manager.query(
        `INSERT INTO reporting.processed_events (
           event_id, event_type, aggregate_id, occurred_at, payload
         )
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          event.eventId,
          event.eventType,
          event.aggregateId,
          event.occurredAt,
          JSON.stringify(event.payload ?? {}),
        ],
      );

      // 2. Identify target date windows and dimensions
      const timezone = 'Asia/Ho_Chi_Minh';
      const currency =
        event.payload?.currencyCode ?? event.payload?.currency ?? 'VND';
      const dailyWindow = this.getDateWindowInTimezone(
        event.occurredAt,
        timezone,
      );
      const windows = [dailyWindow, 'ALL_TIME'];

      const dimensions: Array<{ type: string; value: string }> = [
        { type: 'OVERALL', value: 'ALL' },
      ];
      if (event.payload?.shopId) {
        dimensions.push({ type: 'SHOP', value: String(event.payload.shopId) });
      }

      let isReversal = false;
      if (
        event.eventType === 'commerce.payment.failed' ||
        event.eventType === 'commerce.refund.succeeded' ||
        event.eventType === 'commerce.order.cancelled'
      ) {
        isReversal = true;
      }

      // 3. Apply projection to all target windows and dimensions
      for (const window of windows) {
        for (const dim of dimensions) {
          await this.applyEventToProjection(
            manager,
            event,
            window,
            timezone,
            currency,
            dim.type,
            dim.value,
          );
        }
      }

      // 4. Update freshness monitoring
      const occurredDate = new Date(event.occurredAt);
      const lagSeconds = Math.max(
        0,
        Math.floor((Date.now() - occurredDate.getTime()) / 1000),
      );
      const freshnessStatus = lagSeconds > 300 ? 'STALE' : 'FRESH';

      await manager.query(
        `UPDATE reporting.freshness_monitoring
         SET last_event_id = $1,
             last_event_type = $2,
             last_event_timestamp = $3,
             last_projected_at = NOW(),
             events_processed_count = events_processed_count + 1,
             reversals_processed_count = reversals_processed_count + $4,
             status = $5
         WHERE projection_name = 'KPI_OVERALL'`,
        [
          event.eventId,
          event.eventType,
          event.occurredAt,
          isReversal ? 1 : 0,
          freshnessStatus,
        ],
      );

      return {
        accepted: true,
        duplicate: false,
        applied: true,
        isReversal,
      };
    });
  }

  async processBatch(events: DomainEventDto[]): Promise<{
    total: number;
    applied: number;
    duplicates: number;
    reversals: number;
  }> {
    // Sort events in causal timestamp order
    const sorted = [...events].sort(
      (a, b) =>
        new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
    );

    let applied = 0;
    let duplicates = 0;
    let reversals = 0;

    for (const evt of sorted) {
      const res = await this.processEvent(evt);
      if (res.applied) applied += 1;
      if (res.duplicate) duplicates += 1;
      if (res.isReversal) reversals += 1;
    }

    return { total: events.length, applied, duplicates, reversals };
  }

  async getKpiSummary(query: KpiQueryDto) {
    const timezone = query.timezone || 'Asia/Ho_Chi_Minh';
    const currency = query.currency || 'VND';
    const dimensionType = query.dimensionType || 'OVERALL';
    const dimensionValue = query.dimensionValue || 'ALL';

    let dateWindow = 'ALL_TIME';
    if (query.window === 'DAILY') {
      dateWindow =
        query.date ||
        this.getDateWindowInTimezone(new Date().toISOString(), timezone);
    }

    const rows = (await this.db.query(
      `SELECT * FROM reporting.kpi_projections
       WHERE date_window = $1
         AND timezone = $2
         AND currency = $3
         AND dimension_type = $4
         AND dimension_value = $5`,
      [dateWindow, timezone, currency, dimensionType, dimensionValue],
    )) as KpiProjectionRow[];

    const freshness = await this.getFreshnessStatus();
    const row = rows[0];

    return {
      query: {
        dateWindow,
        window: query.window || 'ALL_TIME',
        timezone,
        currency,
        dimensionType,
        dimensionValue,
      },
      metrics: {
        gmvAmount: row?.gmv_amount ?? '0',
        paidAmount: row?.paid_amount ?? '0',
        refundedAmount: row?.refunded_amount ?? '0',
        netRevenueAmount: row?.net_revenue_amount ?? '0',
        orderCount: row?.order_count ?? 0,
        orderStatusCounts: row?.order_status_counts ?? {},
        payments: {
          successCount: row?.payment_success_count ?? 0,
          failedCount: row?.payment_failed_count ?? 0,
          failedAmount: row?.payment_failed_amount ?? '0',
        },
        refunds: {
          count: row?.refund_count ?? 0,
          amount: row?.refunded_amount ?? '0',
        },
        users: {
          newUsersCount: row?.new_users_count ?? 0,
          activeUsersCount: row?.active_users_count ?? 0,
        },
        products: {
          activeProductsCount: row?.active_products_count ?? 0,
        },
        auctions: {
          auctionCount: row?.auction_count ?? 0,
          bidCount: row?.bid_count ?? 0,
          bidVolumeAmount: row?.bid_volume_amount ?? '0',
          highestBidAmount: row?.highest_bid_amount ?? '0',
        },
        deliveries: {
          deliveryCount: row?.delivery_count ?? 0,
          deliveryStatusCounts: row?.delivery_status_counts ?? {},
        },
      },
      freshness,
    };
  }

  async getFreshnessStatus() {
    const rows = (await this.db.query(
      `SELECT * FROM reporting.freshness_monitoring WHERE projection_name = 'KPI_OVERALL'`,
    )) as FreshnessMonitoringRow[];

    const row = rows[0];
    const lastEventTime = row?.last_event_timestamp
      ? new Date(row.last_event_timestamp)
      : null;
    const now = Date.now();
    const lagSeconds = lastEventTime
      ? Math.max(0, Math.floor((now - lastEventTime.getTime()) / 1000))
      : 0;

    return {
      projectionName: 'KPI_OVERALL',
      lastEventId: row?.last_event_id ?? null,
      lastEventType: row?.last_event_type ?? null,
      lastEventTimestamp: lastEventTime ? lastEventTime.toISOString() : null,
      lastProjectedAt: row?.last_projected_at
        ? new Date(row.last_projected_at).toISOString()
        : new Date().toISOString(),
      lagSeconds,
      status: row?.status ?? 'FRESH',
      eventsProcessedCount: Number(row?.events_processed_count ?? 0),
      duplicatesDetectedCount: Number(row?.duplicates_detected_count ?? 0),
      reversalsProcessedCount: Number(row?.reversals_processed_count ?? 0),
      eventualConsistencySla:
        'P99 projection lag < 5s; target SLA freshness window < 300s (eventual consistency).',
      consistency: {
        model: 'EVENTUAL_CONSISTENCY',
        slaStatement:
          'KPI projections are asynchronously computed with target freshness lag < 5 minutes (300 seconds).',
      },
    };
  }

  private async applyEventToProjection(
    manager: EntityManager,
    event: DomainEventDto,
    dateWindow: string,
    timezone: string,
    currency: string,
    dimensionType: string,
    dimensionValue: string,
  ): Promise<void> {
    // Ensure projection row exists
    await manager.query(
      `INSERT INTO reporting.kpi_projections (
         id, date_window, timezone, currency, dimension_type, dimension_value,
         last_projected_at, version
       )
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), 1)
       ON CONFLICT (date_window, timezone, currency, dimension_type, dimension_value) DO NOTHING`,
      [
        randomUUID(),
        dateWindow,
        timezone,
        currency,
        dimensionType,
        dimensionValue,
      ],
    );

    // Fetch existing row for update
    const rows = (await manager.query(
      `SELECT * FROM reporting.kpi_projections
       WHERE date_window = $1
         AND timezone = $2
         AND currency = $3
         AND dimension_type = $4
         AND dimension_value = $5
       FOR UPDATE`,
      [dateWindow, timezone, currency, dimensionType, dimensionValue],
    )) as KpiProjectionRow[];

    const current = rows[0];
    if (!current) return;

    let gmv = BigInt(current.gmv_amount);
    let paid = BigInt(current.paid_amount);
    let refunded = BigInt(current.refunded_amount);
    let netRevenue = BigInt(current.net_revenue_amount);
    let orderCount = current.order_count;
    const orderStatuses: Record<string, number> = {
      ...(current.order_status_counts ?? {}),
    };

    let paymentSuccessCount = current.payment_success_count;
    let paymentFailedCount = current.payment_failed_count;
    let paymentFailedAmount = BigInt(current.payment_failed_amount);
    let refundCount = current.refund_count;

    let newUsersCount = current.new_users_count;
    const activeUsers = new Set<string>(current.active_users_list ?? []);
    const activeProducts = new Set<string>(current.active_products_list ?? []);

    let auctionCount = current.auction_count;
    let bidCount = current.bid_count;
    let bidVolume = BigInt(current.bid_volume_amount);
    let highestBid = BigInt(current.highest_bid_amount);

    let deliveryCount = current.delivery_count;
    const deliveryStatuses: Record<string, number> = {
      ...(current.delivery_status_counts ?? {}),
    };

    const payload = event.payload ?? {};

    switch (event.eventType) {
      case 'commerce.order.created': {
        const amount = BigInt(payload.totalAmount ?? payload.amount ?? 0);
        gmv += amount;
        orderCount += 1;
        orderStatuses['PENDING_PAYMENT'] =
          (orderStatuses['PENDING_PAYMENT'] ?? 0) + 1;
        if (payload.buyerUserId) activeUsers.add(String(payload.buyerUserId));
        break;
      }

      case 'commerce.payment.succeeded': {
        const amount = BigInt(payload.amount ?? 0);
        paid += amount;
        netRevenue += amount;
        paymentSuccessCount += 1;

        if (
          orderStatuses['PENDING_PAYMENT'] &&
          orderStatuses['PENDING_PAYMENT'] > 0
        ) {
          orderStatuses['PENDING_PAYMENT'] -= 1;
        }
        orderStatuses['PAID'] = (orderStatuses['PAID'] ?? 0) + 1;

        if (payload.buyerUserId) activeUsers.add(String(payload.buyerUserId));
        break;
      }

      case 'commerce.payment.failed': {
        // Reversal handling: payment failed does not count towards paid GMV
        const amount = BigInt(payload.amount ?? 0);
        paymentFailedCount += 1;
        paymentFailedAmount += amount;
        break;
      }

      case 'commerce.refund.succeeded': {
        // Reversal handling: refund reduces net revenue and tracks refund counts
        const amount = BigInt(payload.amount ?? 0);
        refunded += amount;
        netRevenue = netRevenue >= amount ? netRevenue - amount : 0n;
        refundCount += 1;
        orderStatuses['REFUNDED'] = (orderStatuses['REFUNDED'] ?? 0) + 1;
        break;
      }

      case 'commerce.order.cancelled': {
        // Reversal handling: order cancelled transitions status and reconciles unfulfilled amount
        const amount = BigInt(payload.totalAmount ?? payload.amount ?? 0);
        if (
          orderStatuses['PENDING_PAYMENT'] &&
          orderStatuses['PENDING_PAYMENT'] > 0
        ) {
          orderStatuses['PENDING_PAYMENT'] -= 1;
          gmv = gmv >= amount ? gmv - amount : 0n;
        } else if (orderStatuses['PAID'] && orderStatuses['PAID'] > 0) {
          orderStatuses['PAID'] -= 1;
        }
        orderStatuses['CANCELLED'] = (orderStatuses['CANCELLED'] ?? 0) + 1;
        break;
      }

      case 'identity.user.registered': {
        newUsersCount += 1;
        if (payload.userId) activeUsers.add(String(payload.userId));
        break;
      }

      case 'identity.user.activity': {
        if (payload.userId) activeUsers.add(String(payload.userId));
        break;
      }

      case 'catalog.product.activated': {
        const prodKey = String(
          payload.productId || payload.skuId || event.aggregateId,
        );
        activeProducts.add(prodKey);
        break;
      }

      case 'catalog.product.deactivated': {
        const prodKey = String(
          payload.productId || payload.skuId || event.aggregateId,
        );
        activeProducts.delete(prodKey);
        break;
      }

      case 'auction.auction.created': {
        auctionCount += 1;
        break;
      }

      case 'auction.bid.placed': {
        const bidAmt = BigInt(payload.bidAmount ?? payload.amount ?? 0);
        bidCount += 1;
        bidVolume += bidAmt;
        if (bidAmt > highestBid) highestBid = bidAmt;
        if (payload.bidderUserId) activeUsers.add(String(payload.bidderUserId));
        break;
      }

      case 'fulfillment.delivery.updated': {
        const status = String(payload.status ?? 'IN_TRANSIT');
        deliveryStatuses[status] = (deliveryStatuses[status] ?? 0) + 1;
        deliveryCount += 1;
        break;
      }

      default:
        this.logger.debug(
          `Unhandled event type in projection: ${event.eventType}`,
        );
    }

    await manager.query(
      `UPDATE reporting.kpi_projections
       SET gmv_amount = $1,
           paid_amount = $2,
           refunded_amount = $3,
           net_revenue_amount = $4,
           order_count = $5,
           order_status_counts = $6::jsonb,
           payment_success_count = $7,
           payment_failed_count = $8,
           payment_failed_amount = $9,
           refund_count = $10,
           new_users_count = $11,
           active_users_count = $12,
           active_users_list = $13::jsonb,
           active_products_count = $14,
           active_products_list = $15::jsonb,
           auction_count = $16,
           bid_count = $17,
           bid_volume_amount = $18,
           highest_bid_amount = $19,
           delivery_count = $20,
           delivery_status_counts = $21::jsonb,
           last_event_id = $22,
           last_event_timestamp = $23,
           last_projected_at = NOW(),
           version = version + 1
       WHERE id = $24`,
      [
        gmv.toString(),
        paid.toString(),
        refunded.toString(),
        netRevenue.toString(),
        orderCount,
        JSON.stringify(orderStatuses),
        paymentSuccessCount,
        paymentFailedCount,
        paymentFailedAmount.toString(),
        refundCount,
        newUsersCount,
        activeUsers.size,
        JSON.stringify(Array.from(activeUsers)),
        activeProducts.size,
        JSON.stringify(Array.from(activeProducts)),
        auctionCount,
        bidCount,
        bidVolume.toString(),
        highestBid.toString(),
        deliveryCount,
        JSON.stringify(deliveryStatuses),
        event.eventId,
        event.occurredAt,
        current.id,
      ],
    );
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
    return formatter.format(date); // YYYY-MM-DD
  }
}
