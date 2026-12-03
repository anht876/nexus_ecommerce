import { describe, expect, it } from 'vitest';
import { AuctionSchedulerMetricsService } from './auction-scheduler-metrics.service.js';

describe('AuctionSchedulerMetricsService', () => {
  it('tracks transition lag in seconds and exports a Prometheus gauge', () => {
    const metrics = new AuctionSchedulerMetricsService();
    const lag = metrics.observeLag(
      'start',
      '2026-11-13T10:00:00.000Z',
      new Date('2026-11-13T10:00:01.250Z'),
    );
    metrics.observeLag(
      'end',
      '2026-11-13T10:00:00.000Z',
      new Date('2026-11-13T10:00:02.500Z'),
    );
    expect(lag).toBe(1.25);
    expect(metrics.getSnapshot()).toEqual({ start: 1.25, end: 2.5 });
    expect(metrics.renderPrometheusMetrics()).toContain(
      'auction_scheduler_lag_seconds{transition="start"} 1.25',
    );
    expect(metrics.renderPrometheusMetrics()).toContain(
      'auction_scheduler_lag_seconds{transition="end"} 2.5',
    );
  });

  it('clamps negative scheduler lag to zero', () => {
    const metrics = new AuctionSchedulerMetricsService();
    expect(
      metrics.observeLag(
        'end',
        '2026-11-13T10:00:01.000Z',
        new Date('2026-11-13T10:00:00.000Z'),
      ),
    ).toBe(0);
  });
});
