import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it } from 'vitest';
import { AdminReportingService } from './admin-reporting.service.js';
import { AdminReportQueryDto } from './dto/admin-report-query.dto.js';

describe('AdminReportingService (NEX-REP-03)', () => {
  let service: AdminReportingService;
  let mockDb: DataSource;
  let queryData: {
    dailyMetrics: any[];
    kpiProjections: any[];
    processedEvents: any[];
  };

  beforeEach(() => {
    queryData = {
      dailyMetrics: [
        {
          metric_date: '2026-10-21',
          timezone: 'Asia/Ho_Chi_Minh',
          dimension_type: 'OVERALL',
          dimension_value: 'ALL',
          gmv_amount: '50000000000', // 50 tỷ VND
          paid_amount: '40000000000', // 40 tỷ VND
          refunded_amount: '5000000000', // 5 tỷ VND
          net_revenue_amount: '35000000000', // 35 tỷ VND
          order_count: 50,
          order_status_counts: { PAID: 40, REFUNDED: 10 },
          successful_payment_count: 40,
          failed_payment_count: 5,
          failed_payment_amount: '2000000000',
          refund_count: 10,
          new_users_count: 15,
          active_users_count: 80,
          active_products_count: 120,
          auction_count: 4,
          bid_count: 20,
          delivery_count: 35,
        },
        {
          metric_date: '2026-10-22',
          timezone: 'Asia/Ho_Chi_Minh',
          dimension_type: 'OVERALL',
          dimension_value: 'ALL',
          gmv_amount: '70000000000', // 70 tỷ VND
          paid_amount: '60000000000', // 60 tỷ VND
          refunded_amount: '10000000000', // 10 tỷ VND
          net_revenue_amount: '50000000000', // 50 tỷ VND
          order_count: 70,
          order_status_counts: { PAID: 60, REFUNDED: 10 },
          successful_payment_count: 60,
          failed_payment_count: 8,
          failed_payment_amount: '3000000000',
          refund_count: 10,
          new_users_count: 25,
          active_users_count: 110,
          active_products_count: 140,
          auction_count: 6,
          bid_count: 35,
          delivery_count: 50,
        },
      ],
      kpiProjections: [
        {
          id: 'proj-all-time',
          date_window: 'ALL_TIME',
          timezone: 'Asia/Ho_Chi_Minh',
          currency: 'VND',
          dimension_type: 'OVERALL',
          dimension_value: 'ALL',
          gmv_amount: '120000000000', // 120 tỷ VND
          paid_amount: '100000000000', // 100 tỷ VND
          refunded_amount: '15000000000', // 15 tỷ VND
          net_revenue_amount: '85000000000', // 85 tỷ VND
          order_count: 120,
          order_status_counts: { PAID: 100, REFUNDED: 20 },
          payment_success_count: 100,
          payment_failed_count: 13,
          payment_failed_amount: '5000000000',
          refund_count: 20,
          new_users_count: 40,
          active_users_count: 150,
          active_products_count: 140,
          auction_count: 10,
          bid_count: 55,
          bid_volume_amount: '15000000000',
          highest_bid_amount: '2000000000',
          delivery_count: 85,
          delivery_status_counts: { DELIVERED: 70, IN_TRANSIT: 15 },
        },
      ],
      processedEvents: [
        {
          event_id: 'evt-001',
          event_type: 'commerce.order.created',
          aggregate_id: 'ord-001',
          occurred_at: new Date('2026-10-22T08:00:00.000Z'),
          processed_at: new Date('2026-10-22T08:00:01.000Z'),
          payload: {
            orderId: 'ord-001',
            buyerUserId: 'usr-buyer-001',
            email: 'customer.vip@nexus.local',
            totalAmount: '1200000',
          },
        },
      ],
    };

    mockDb = {
      query: async (sql: string, params: any[] = []): Promise<any[]> => {
        if (
          sql.includes('COUNT(*)::int as total FROM reporting.daily_metrics')
        ) {
          return [{ total: queryData.dailyMetrics.length }];
        }
        if (sql.includes('SELECT * FROM reporting.daily_metrics')) {
          return queryData.dailyMetrics;
        }
        if (sql.includes('SELECT * FROM reporting.kpi_projections')) {
          return queryData.kpiProjections;
        }
        if (
          sql.includes('COUNT(*)::int as total FROM reporting.processed_events')
        ) {
          return [{ total: queryData.processedEvents.length }];
        }
        if (sql.includes('FROM reporting.processed_events')) {
          return queryData.processedEvents;
        }
        return [];
      },
    } as unknown as DataSource;

    service = new AdminReportingService(mockDb);
  });

  describe('Validation & Allow-lists', () => {
    it('throws 400 when dimensionType is not in allow-list', () => {
      const query: AdminReportQueryDto = { dimensionType: 'INVALID_DIM' };
      expect(() => service.validateQuery(query)).toThrow(BadRequestException);
      try {
        service.validateQuery(query);
      } catch (err: any) {
        expect(err.response.code).toBe('INVALID_DIMENSION_TYPE');
      }
    });

    it('throws 400 when status is not in allow-list', () => {
      const query: AdminReportQueryDto = { status: 'ILLEGAL_STATUS' };
      expect(() => service.validateQuery(query)).toThrow(BadRequestException);
      try {
        service.validateQuery(query);
      } catch (err: any) {
        expect(err.response.code).toBe('INVALID_STATUS_FILTER');
      }
    });

    it('throws 400 when currency is not VND', () => {
      const query: AdminReportQueryDto = { currency: 'USD' };
      expect(() => service.validateQuery(query)).toThrow(BadRequestException);
      try {
        service.validateQuery(query);
      } catch (err: any) {
        expect(err.response.code).toBe('INVALID_CURRENCY_FILTER');
      }
    });

    it('throws 400 when date format is invalid', () => {
      const query: AdminReportQueryDto = { fromDate: '2026/10/22' };
      expect(() => service.validateQuery(query)).toThrow(BadRequestException);
      try {
        service.validateQuery(query);
      } catch (err: any) {
        expect(err.response.code).toBe('DATE_RANGE_INVALID');
      }
    });

    it('throws 400 when fromDate is chronologically after toDate', () => {
      const query: AdminReportQueryDto = {
        fromDate: '2026-10-25',
        toDate: '2026-10-20',
      };
      expect(() => service.validateQuery(query)).toThrow(BadRequestException);
      try {
        service.validateQuery(query);
      } catch (err: any) {
        expect(err.response.code).toBe('DATE_RANGE_INVALID');
        expect(err.response.message).toContain(
          'fromDate cannot be after toDate',
        );
      }
    });

    it('throws 400 when date range exceeds 90 days cap', () => {
      const query: AdminReportQueryDto = {
        fromDate: '2026-01-01',
        toDate: '2026-05-01', // ~120 days
      };
      expect(() => service.validateQuery(query)).toThrow(BadRequestException);
      try {
        service.validateQuery(query);
      } catch (err: any) {
        expect(err.response.code).toBe('DATE_RANGE_EXCEEDS_CAP');
        expect(err.response.message).toContain(
          'exceeds maximum cap of 90 days',
        );
      }
    });

    it('passes validation when date range is within 90 days and filters are allowed', () => {
      const query: AdminReportQueryDto = {
        fromDate: '2026-10-01',
        toDate: '2026-10-22',
        dimensionType: 'SHOP',
        currency: 'VND',
        status: 'PAID',
      };
      expect(() => service.validateQuery(query)).not.toThrow();
    });
  });

  describe('Numeric Accuracy & BIGINT Computations', () => {
    it('accurately aggregates large monetary sums without float rounding loss', async () => {
      const report = await service.getOverviewReport({
        fromDate: '2026-10-21',
        toDate: '2026-10-22',
        dimensionType: 'OVERALL',
      });

      // 50 tỷ + 70 tỷ = 120 tỷ VND exactly
      expect(report.metrics.gmvAmount).toBe('120000000000');
      // 40 tỷ + 60 tỷ = 100 tỷ VND exactly
      expect(report.metrics.paidAmount).toBe('100000000000');
      // 5 tỷ + 10 tỷ = 15 tỷ VND
      expect(report.metrics.refundedAmount).toBe('15000000000');
      // 35 tỷ + 50 tỷ = 85 tỷ VND
      expect(report.metrics.netRevenueAmount).toBe('85000000000');

      expect(report.numericPrecision.mode).toBe('BIGINT_WHOLE_VND');
      expect(report.numericPrecision.floatingPointErrorProtected).toBe(true);
    });
  });

  describe('PII Data Masking', () => {
    it('masks emails and user IDs in audit event logs', async () => {
      const auditLog = await service.getEventsAuditLog({
        fromDate: '2026-10-22',
        toDate: '2026-10-22',
      });

      expect(auditLog.data).toHaveLength(1);
      const event = auditLog.data[0];

      // Email customer.vip@nexus.local must be masked
      expect(event.payload.email).toBe('c***p@nexus.local');
      // User ID usr-buyer-001 must be masked
      expect(event.payload.buyerUserId).toBe('usr-***001');
    });
  });

  describe('Pagination & Limit', () => {
    it('returns structured pagination metadata for daily metrics', async () => {
      const result = await service.getDailyReport({
        page: 1,
        limit: 10,
        dimensionType: 'OVERALL',
      });

      expect(result.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 2,
        totalPages: 1,
      });
      expect(result.data).toHaveLength(2);
    });
  });
});
