import { describe, expect, it } from 'vitest';
import { AuctionSchedulerMetricsController } from './auction-scheduler-metrics.controller.js';
import { AuctionSchedulerMetricsService } from './auction-scheduler-metrics.service.js';

describe('AuctionSchedulerMetricsController', () => {
  it('returns Prometheus exposition text for scheduler lag', () => {
    const metrics = new AuctionSchedulerMetricsService();
    const controller = new AuctionSchedulerMetricsController(metrics);
    expect(controller.getMetrics()).toContain(
      'auction_scheduler_lag_seconds{transition="start"} 0',
    );
  });
});
