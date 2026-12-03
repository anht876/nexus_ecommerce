import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuctionSchedulerMetricsService } from './auction-scheduler-metrics.service.js';

@ApiTags('Metrics')
@Controller()
export class AuctionSchedulerMetricsController {
  constructor(private readonly metrics: AuctionSchedulerMetricsService) {}

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  @ApiOperation({
    summary: 'Expose auction scheduler lag metrics for Prometheus scraping',
  })
  @ApiResponse({
    status: 200,
    description: 'Prometheus text exposition format.',
    schema: {
      type: 'string',
      example:
        'auction_scheduler_lag_seconds{transition="start"} 0.125\\nauction_scheduler_lag_seconds{transition="end"} 0',
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 409, description: 'Request conflict' })
  getMetrics(): string {
    return this.metrics.renderPrometheusMetrics();
  }
}
