import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdminReportQueryDto } from './dto/admin-report-query.dto.js';

const ALLOWED_DIMENSION_TYPES = ['OVERALL', 'SHOP', 'CATEGORY'];
const ALLOWED_ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'CANCELLED',
  'REFUNDED',
];
const ALLOWED_CURRENCIES = ['VND'];
const MAX_DATE_RANGE_DAYS = 90;

@Injectable()
export class AdminReportingService {
  constructor(private readonly db: DataSource) {}

  /**
   * Validate allow-lists, date format, chronological order, and 90-day large range cap.
   */
  validateQuery(query: AdminReportQueryDto): void {
    // 1. Allow-list validation
    if (
      query.dimensionType &&
      !ALLOWED_DIMENSION_TYPES.includes(query.dimensionType)
    ) {
      throw new BadRequestException({
        code: 'INVALID_DIMENSION_TYPE',
        message: `dimensionType must be one of: ${ALLOWED_DIMENSION_TYPES.join(', ')}`,
      });
    }

    if (query.status && !ALLOWED_ORDER_STATUSES.includes(query.status)) {
      throw new BadRequestException({
        code: 'INVALID_STATUS_FILTER',
        message: `status must be one of: ${ALLOWED_ORDER_STATUSES.join(', ')}`,
      });
    }

    if (query.currency && !ALLOWED_CURRENCIES.includes(query.currency)) {
      throw new BadRequestException({
        code: 'INVALID_CURRENCY_FILTER',
        message: `currency must be one of: ${ALLOWED_CURRENCIES.join(', ')}`,
      });
    }

    // 2. Date format validation (YYYY-MM-DD)
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

    if (query.fromDate && !dateRegex.test(query.fromDate)) {
      throw new BadRequestException({
        code: 'DATE_RANGE_INVALID',
        message: 'fromDate must be in YYYY-MM-DD format.',
      });
    }

    if (query.toDate && !dateRegex.test(query.toDate)) {
      throw new BadRequestException({
        code: 'DATE_RANGE_INVALID',
        message: 'toDate must be in YYYY-MM-DD format.',
      });
    }

    if (query.fromDate && isNaN(new Date(query.fromDate).getTime())) {
      throw new BadRequestException({
        code: 'DATE_RANGE_INVALID',
        message: 'fromDate is not a valid calendar date.',
      });
    }

    if (query.toDate && isNaN(new Date(query.toDate).getTime())) {
      throw new BadRequestException({
        code: 'DATE_RANGE_INVALID',
        message: 'toDate is not a valid calendar date.',
      });
    }

    // 3. Chronological order & Large range cap
    if (query.fromDate && query.toDate) {
      const from = new Date(query.fromDate);
      const to = new Date(query.toDate);

      if (from > to) {
        throw new BadRequestException({
          code: 'DATE_RANGE_INVALID',
          message: 'fromDate cannot be after toDate.',
        });
      }

      const diffDays = Math.round(
        (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24),
      );
      if (diffDays > MAX_DATE_RANGE_DAYS) {
        throw new BadRequestException({
          code: 'DATE_RANGE_EXCEEDS_CAP',
          message: `Requested date range of ${diffDays} days exceeds maximum cap of ${MAX_DATE_RANGE_DAYS} days.`,
        });
      }
    }
  }

  /**
   * Admin Overview KPI Report with exact BIGINT numeric precision.
   */
  async getOverviewReport(query: AdminReportQueryDto) {
    this.validateQuery(query);

    const timezone = 'Asia/Ho_Chi_Minh';
    const currency = query.currency || 'VND';
    const dimensionType = query.dimensionType || 'OVERALL';
    const dimensionValue = query.dimensionValue || 'ALL';

    let gmv = 0n;
    let paid = 0n;
    let refunded = 0n;
    let netRevenue = 0n;
    let orderCount = 0;
    const orderStatusCounts: Record<string, number> = {};
    let successPayments = 0;
    let failedPayments = 0;
    let failedAmount = 0n;
    let refundCount = 0;
    let newUsers = 0;
    let activeUsers = 0;
    let activeProducts = 0;
    let auctions = 0;
    let bids = 0;
    let bidVolume = 0n;
    let highestBid = 0n;
    let deliveries = 0;
    const deliveryStatuses: Record<string, number> = {};

    if (query.fromDate && query.toDate) {
      // Query aggregated range from daily_metrics
      const rows = await this.db.query(
        `SELECT * FROM reporting.daily_metrics
         WHERE metric_date >= $1 AND metric_date <= $2
           AND timezone = $3 AND dimension_type = $4 AND dimension_value = $5
         ORDER BY metric_date ASC`,
        [query.fromDate, query.toDate, timezone, dimensionType, dimensionValue],
      );

      for (const row of rows) {
        gmv += BigInt(row.gmv_amount);
        paid += BigInt(row.paid_amount);
        refunded += BigInt(row.refunded_amount);
        netRevenue += BigInt(row.net_revenue_amount);
        orderCount += Number(row.order_count);
        successPayments += Number(row.successful_payment_count);
        failedPayments += Number(row.failed_payment_count);
        failedAmount += BigInt(row.failed_payment_amount);
        refundCount += Number(row.refund_count);
        newUsers += Number(row.new_users_count);
        activeUsers = Math.max(activeUsers, Number(row.active_users_count));
        activeProducts = Math.max(
          activeProducts,
          Number(row.active_products_count),
        );
        auctions += Number(row.auction_count);
        bids += Number(row.bid_count);
        deliveries += Number(row.delivery_count);

        const statuses = row.order_status_counts ?? {};
        for (const [st, cnt] of Object.entries(statuses)) {
          orderStatusCounts[st] = (orderStatusCounts[st] ?? 0) + Number(cnt);
        }
      }
    } else {
      // Query ALL_TIME or specific date from kpi_projections
      const dateWindow = query.fromDate || 'ALL_TIME';
      const rows = await this.db.query(
        `SELECT * FROM reporting.kpi_projections
         WHERE date_window = $1 AND timezone = $2 AND currency = $3
           AND dimension_type = $4 AND dimension_value = $5`,
        [dateWindow, timezone, currency, dimensionType, dimensionValue],
      );

      if (rows.length > 0) {
        const row = rows[0];
        gmv = BigInt(row.gmv_amount);
        paid = BigInt(row.paid_amount);
        refunded = BigInt(row.refunded_amount);
        netRevenue = BigInt(row.net_revenue_amount);
        orderCount = Number(row.order_count);
        Object.assign(orderStatusCounts, row.order_status_counts ?? {});
        successPayments = Number(row.payment_success_count);
        failedPayments = Number(row.payment_failed_count);
        failedAmount = BigInt(row.payment_failed_amount);
        refundCount = Number(row.refund_count);
        newUsers = Number(row.new_users_count);
        activeUsers = Number(row.active_users_count);
        activeProducts = Number(row.active_products_count);
        auctions = Number(row.auction_count);
        bids = Number(row.bid_count);
        bidVolume = BigInt(row.bid_volume_amount);
        highestBid = BigInt(row.highest_bid_amount);
        deliveries = Number(row.delivery_count);
        Object.assign(deliveryStatuses, row.delivery_status_counts ?? {});
      }
    }

    // Filter status if requested
    if (query.status) {
      orderCount = orderStatusCounts[query.status] ?? 0;
    }

    return {
      dateRange: {
        fromDate: query.fromDate ?? 'ALL_TIME',
        toDate: query.toDate ?? 'ALL_TIME',
        timezone,
        currency,
      },
      filters: {
        dimensionType,
        dimensionValue,
        status: query.status ?? 'ALL',
      },
      metrics: {
        gmvAmount: gmv.toString(),
        paidAmount: paid.toString(),
        refundedAmount: refunded.toString(),
        netRevenueAmount: netRevenue.toString(),
        orderCount,
        orderStatusCounts,
        payments: {
          successCount: successPayments,
          failedCount: failedPayments,
          failedAmount: failedAmount.toString(),
        },
        refunds: {
          count: refundCount,
          amount: refunded.toString(),
        },
        users: {
          newUsersCount: newUsers,
          activeUsersCount: activeUsers,
        },
        products: {
          activeProductsCount: activeProducts,
        },
        auctions: {
          auctionCount: auctions,
          bidCount: bids,
          bidVolumeAmount: bidVolume.toString(),
          highestBidAmount: highestBid.toString(),
        },
        deliveries: {
          deliveryCount: deliveries,
          deliveryStatusCounts: deliveryStatuses,
        },
      },
      numericPrecision: {
        mode: 'BIGINT_WHOLE_VND',
        floatingPointErrorProtected: true,
      },
    };
  }

  /**
   * Paginated daily metrics list for admin reporting.
   */
  async getDailyReport(query: AdminReportQueryDto) {
    this.validateQuery(query);

    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];

    if (query.fromDate) {
      params.push(query.fromDate);
      conditions.push(`metric_date >= $${params.length}`);
    }

    if (query.toDate) {
      params.push(query.toDate);
      conditions.push(`metric_date <= $${params.length}`);
    }

    if (query.dimensionType) {
      params.push(query.dimensionType);
      conditions.push(`dimension_type = $${params.length}`);
    }

    if (query.dimensionValue) {
      params.push(query.dimensionValue);
      conditions.push(`dimension_value = $${params.length}`);
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await this.db.query(
      `SELECT COUNT(*)::int as total FROM reporting.daily_metrics ${where}`,
      params,
    );
    const total = countResult[0]?.total ?? 0;

    params.push(limit);
    const limitIndex = params.length;
    params.push(offset);
    const offsetIndex = params.length;

    const rows = await this.db.query(
      `SELECT * FROM reporting.daily_metrics ${where}
       ORDER BY metric_date DESC
       LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
      params,
    );

    return {
      data: rows.map((r: any) => ({
        metricDate: r.metric_date,
        timezone: r.timezone,
        dimensionType: r.dimension_type,
        dimensionValue: r.dimension_value,
        gmvAmount: r.gmv_amount,
        paidAmount: r.paid_amount,
        refundedAmount: r.refunded_amount,
        netRevenueAmount: r.net_revenue_amount,
        orderCount: r.order_count,
        orderStatusCounts: r.order_status_counts ?? {},
        successfulPaymentCount: r.successful_payment_count,
        failedPaymentCount: r.failed_payment_count,
        refundCount: r.refund_count,
        newUsersCount: r.new_users_count,
        activeUsersCount: r.active_users_count,
        activeProductsCount: r.active_products_count,
        auctionCount: r.auction_count,
        bidCount: r.bid_count,
        deliveryCount: r.delivery_count,
        version: r.version,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Paginated audit event log with PII masked.
   */
  async getEventsAuditLog(query: AdminReportQueryDto) {
    this.validateQuery(query);

    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];

    if (query.fromDate) {
      params.push(query.fromDate);
      conditions.push(`occurred_at >= $${params.length}`);
    }

    if (query.toDate) {
      params.push(`${query.toDate}T23:59:59.999Z`);
      conditions.push(`occurred_at <= $${params.length}`);
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await this.db.query(
      `SELECT COUNT(*)::int as total FROM reporting.processed_events ${where}`,
      params,
    );
    const total = countResult[0]?.total ?? 0;

    params.push(limit);
    const limitIndex = params.length;
    params.push(offset);
    const offsetIndex = params.length;

    const rows = await this.db.query(
      `SELECT event_id, event_type, aggregate_id, occurred_at, processed_at, payload
       FROM reporting.processed_events ${where}
       ORDER BY occurred_at DESC
       LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
      params,
    );

    const maskedData = rows.map((r: any) => ({
      eventId: r.event_id,
      eventType: r.event_type,
      aggregateId: r.aggregate_id,
      occurredAt: r.occurred_at,
      processedAt: r.processed_at,
      payload: this.maskPiiInPayload(r.payload),
    }));

    return {
      data: maskedData,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Masks sensitive personal data (emails, user IDs) in payloads.
   */
  maskPiiInPayload(payload: any): any {
    if (!payload || typeof payload !== 'object') return payload;

    const clone = { ...payload };

    if (clone.email) {
      clone.email = this.maskEmail(String(clone.email));
    }

    if (clone.buyerUserId) {
      clone.buyerUserId = this.maskUserId(String(clone.buyerUserId));
    }

    if (clone.userId) {
      clone.userId = this.maskUserId(String(clone.userId));
    }

    if (clone.bidderUserId) {
      clone.bidderUserId = this.maskUserId(String(clone.bidderUserId));
    }

    return clone;
  }

  maskUserId(userId: string): string {
    if (!userId) return '';
    if (userId.length <= 6) return 'usr-***';
    return `${userId.slice(0, 4)}***${userId.slice(-3)}`;
  }

  maskEmail(email: string): string {
    if (!email || !email.includes('@')) return '***@***.***';
    const [name, domain] = email.split('@');
    const maskedName =
      name.length > 2 ? `${name[0]}***${name.slice(-1)}` : `${name[0]}***`;
    return `${maskedName}@${domain}`;
  }
}
