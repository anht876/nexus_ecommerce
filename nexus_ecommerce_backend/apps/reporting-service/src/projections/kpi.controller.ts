import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BatchEventsDto, DomainEventDto } from './dto/domain-event.dto.js';
import { KpiQueryDto } from './dto/kpi-query.dto.js';
import { KpiProjectionService } from './kpi-projection.service.js';

@ApiTags('KPI Projections & Freshness Monitoring')
@Controller('reports')
export class KpiController {
  constructor(private readonly kpiService: KpiProjectionService) {}

  @Get('kpis')
  @ApiOperation({
    summary: 'Retrieve aggregated KPI projections',
    description:
      'Fetches business KPI metrics (GMV, order counts, payments/refunds, users, products, auctions, deliveries) with timezone, currency, date window, and dimension filters.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Aggregated KPI metrics with freshness metadata and eventual consistency SLA.',
  })
  async getKpis(@Query() query: KpiQueryDto) {
    return this.kpiService.getKpiSummary(query);
  }

  @Get('freshness')
  @ApiOperation({
    summary: 'Retrieve KPI projection freshness status and lag',
    description:
      'Checks the last projected event timestamp, processing lag in seconds, deduplication count, reversal count, and freshness status against SLA.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Freshness monitoring state and eventual consistency SLA details.',
  })
  async getFreshness() {
    return this.kpiService.getFreshnessStatus();
  }

  @Post('events/ingest')
  @ApiOperation({
    summary: 'Ingest single domain event for KPI projection',
    description:
      'Processes a domain event idempotently. Duplicates are rejected, and reversals adjust projections accordingly.',
  })
  @ApiResponse({
    status: 201,
    description: 'Event processed, applied, or discarded if duplicate.',
  })
  async ingestEvent(@Body() event: DomainEventDto) {
    return this.kpiService.processEvent(event);
  }

  @Post('events/batch')
  @ApiOperation({
    summary: 'Batch ingest domain events for KPI projection',
    description:
      'Processes multiple domain events sequentially in causal timestamp order. Useful for replay and historical projection catch-up.',
  })
  @ApiResponse({
    status: 201,
    description: 'Batch execution result summary.',
  })
  async ingestBatch(@Body() body: BatchEventsDto | DomainEventDto[]) {
    const events = Array.isArray(body) ? body : body.events;
    return this.kpiService.processBatch(events || []);
  }
}
