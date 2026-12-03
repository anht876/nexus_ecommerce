import { Injectable } from '@nestjs/common';

export type AuctionSchedulerTransition = 'start' | 'end';

@Injectable()
export class AuctionSchedulerMetricsService {
  private readonly lagSeconds: Record<AuctionSchedulerTransition, number> = {
    start: 0,
    end: 0,
  };

  observeLag(
    transition: AuctionSchedulerTransition,
    scheduledAt: Date | string,
    processedAt: Date,
  ): number {
    const scheduledTime = new Date(scheduledAt).getTime();
    const lag = Math.max(0, processedAt.getTime() - scheduledTime) / 1000;
    this.lagSeconds[transition] = lag;
    return lag;
  }

  getSnapshot(): Record<AuctionSchedulerTransition, number> {
    return { ...this.lagSeconds };
  }

  renderPrometheusMetrics(): string {
    return [
      '# HELP auction_scheduler_lag_seconds Latest scheduler processing lag in seconds.',
      '# TYPE auction_scheduler_lag_seconds gauge',
      `auction_scheduler_lag_seconds{transition="start"} ${this.lagSeconds.start}`,
      `auction_scheduler_lag_seconds{transition="end"} ${this.lagSeconds.end}`,
      '',
    ].join('\n');
  }
}
