import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { SellerReportingService } from './seller-reporting.service.js';

describe('SellerReportingService inventory summary', () => {
  it('returns seller-scoped zero-safe summary', async () => {
    const query = vi.fn().mockResolvedValueOnce([]);
    const service = new SellerReportingService({
      query,
    } as unknown as DataSource);

    await expect(service.getSummary('seller-1')).resolves.toEqual({
      sellerId: 'seller-1',
      currency: 'VND',
      summary: {
        totalSales: '0',
        totalOrders: 0,
        pendingOrders: 0,
        shippingOrders: 0,
        refundedAmount: '0',
      },
    });
  });

  it('does not fabricate detail data when read model is unavailable', async () => {
    const service = new SellerReportingService({
      query: vi.fn(),
    } as unknown as DataSource);

    await expect(service.getTopProducts('seller-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.getRecentOrders('seller-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.getLowStock('seller-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
