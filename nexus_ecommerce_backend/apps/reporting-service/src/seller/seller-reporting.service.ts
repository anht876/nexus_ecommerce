import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class SellerReportingService {
  constructor(private readonly db: DataSource) {}

  async getSummary(sellerId: string) {
    const rows = await this.db.query(
      `SELECT COALESCE(SUM(paid_amount), 0)::text AS "totalSales",
              COALESCE(SUM(order_count), 0)::int AS "totalOrders",
              COALESCE(SUM(net_revenue_amount), 0)::text AS "netRevenue",
              COALESCE(SUM(refunded_amount), 0)::text AS "refundedAmount",
              COALESCE(SUM(COALESCE((order_status_counts->>'PENDING_PAYMENT')::int, 0)), 0)::int AS "pendingOrders",
              COALESCE(SUM(COALESCE((order_status_counts->>'SHIPPED')::int, 0)), 0)::int AS "shippingOrders"
       FROM reporting.kpi_projections
       WHERE dimension_type = 'SHOP' AND dimension_value = $1`,
      [sellerId],
    );
    const row = rows[0] ?? {};
    return {
      sellerId,
      currency: 'VND',
      summary: {
        totalSales: String(row.totalSales ?? '0'),
        totalOrders: Number(row.totalOrders ?? 0),
        pendingOrders: Number(row.pendingOrders ?? 0),
        shippingOrders: Number(row.shippingOrders ?? 0),
        refundedAmount: String(row.refundedAmount ?? '0'),
      },
    };
  }

  async getSales(sellerId: string, fromDate?: string, toDate?: string) {
    const conditions = ["dimension_type = 'SHOP'", 'dimension_value = $1'];
    const params: unknown[] = [sellerId];
    if (fromDate) {
      params.push(fromDate);
      conditions.push(`date_window >= $${params.length}`);
    }
    if (toDate) {
      params.push(toDate);
      conditions.push(`date_window <= $${params.length}`);
    }
    const rows = await this.db.query(
      `SELECT date_window AS "date", paid_amount::text AS "salesAmount",
              order_count AS "orderCount", refunded_amount::text AS "refundedAmount"
       FROM reporting.kpi_projections
       WHERE ${conditions.join(' AND ')}
       ORDER BY date_window ASC`,
      params,
    );
    return { sellerId, timeSeries: rows };
  }

  async getOrdersMetrics(sellerId: string) {
    const rows = await this.db.query(
      `SELECT order_status_counts AS "statusBreakdown",
              order_count AS "totalOrders",
              payment_success_count AS "successfulPayments",
              payment_failed_count AS "failedPayments"
       FROM reporting.kpi_projections
       WHERE dimension_type = 'SHOP' AND dimension_value = $1
       ORDER BY date_window DESC LIMIT 1`,
      [sellerId],
    );
    return {
      sellerId,
      metrics: rows[0] ?? {
        statusBreakdown: {},
        totalOrders: 0,
        successfulPayments: 0,
        failedPayments: 0,
      },
    };
  }

  async getTopProducts(sellerId: string) {
    throw this.dashboardSourceUnavailable(sellerId);
  }

  async getInventory() {
    throw new ServiceUnavailableException({
      code: 'SELLER_INVENTORY_SOURCE_UNAVAILABLE',
      message:
        'Seller-scoped inventory data is not available from the current Reporting service contracts.',
    });
  }

  async getRecentOrders(sellerId: string) {
    throw this.dashboardSourceUnavailable(sellerId);
  }

  async getLowStock(sellerId: string) {
    throw this.dashboardSourceUnavailable(sellerId);
  }

  private dashboardSourceUnavailable(sellerId: string) {
    return new ServiceUnavailableException({
      code: 'SELLER_DASHBOARD_READ_MODEL_UNAVAILABLE',
      message:
        'Seller dashboard detail data is not available from the current Reporting service contracts.',
      details: { sellerId },
    });
  }

  async getAuctionsPerformance(sellerId: string) {
    const rows = await this.db.query(
      `SELECT COALESCE(SUM(auction_closed_success_count), 0)::int AS "successfulAuctions",
              COALESCE(SUM(auction_closed_failed_count), 0)::int AS "failedAuctions",
              COALESCE(SUM(auction_gmv_amount), 0)::text AS "auctionGmv"
       FROM reporting.kpi_projections
       WHERE dimension_type = 'SHOP' AND dimension_value = $1`,
      [sellerId],
    );

    return {
      sellerId,
      performance: rows[0] || {
        successfulAuctions: 0,
        failedAuctions: 0,
        auctionGmv: '0',
      },
    };
  }
}
