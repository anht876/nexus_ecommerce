import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  RebuildOptionsDto,
  StreamBatchDto,
  StreamEventDto,
} from './dto/stream-event.dto.js';
import { EventProjectionConsumerService } from './event-projection-consumer.service.js';

@ApiTags('Event Projection Consumer & Offsets')
@Controller('reports/consumer')
export class ConsumerController {
  constructor(
    private readonly consumerService: EventProjectionConsumerService,
  ) {}

  @Post('consume')
  @ApiOperation({
    summary: 'Consume domain event from message broker / event stream',
    description:
      'Processes a single stream event with AT_LEAST_ONCE atomic offset commit policy. Guarantees deduplication and transactional projection updates.',
  })
  @ApiResponse({
    status: 201,
    description:
      'Event processed, applied, or discarded if duplicate, and offset committed.',
  })
  async consume(@Body() streamEvent: StreamEventDto) {
    return this.consumerService.consumeEvent(streamEvent);
  }

  @Post('consume-batch')
  @ApiOperation({
    summary: 'Consume batch of stream events',
    description:
      'Processes multiple stream events sequentially in atomic batches.',
  })
  @ApiResponse({
    status: 201,
    description: 'Batch stream consumption summary.',
  })
  async consumeBatch(@Body() body: StreamBatchDto | StreamEventDto[]) {
    const events = Array.isArray(body) ? body : body.events;
    return this.consumerService.consumeBatch(events || []);
  }

  @Get('offsets')
  @ApiOperation({
    summary: 'Get projection stream checkpoints and offsets',
    description:
      'Fetches consumer progress, committed offsets, and last event metadata.',
  })
  @ApiQuery({ name: 'consumerGroup', required: false })
  @ApiResponse({
    status: 200,
    description: 'List of committed projection offsets.',
  })
  async getOffsets(@Query('consumerGroup') consumerGroup?: string) {
    return this.consumerService.getOffsets(consumerGroup);
  }

  @Post('restart')
  @ApiOperation({
    summary: 'Restart consumer and reload checkpoint offset',
    description:
      'Simulates consumer restart, querying committed offset from database to resume consumption seamlessly.',
  })
  @ApiResponse({
    status: 200,
    description: 'Consumer restarted with resumed checkpoint offset.',
  })
  async restartConsumer(@Body('consumerGroup') consumerGroup?: string) {
    return this.consumerService.restartConsumer(consumerGroup);
  }

  @Post('rebuild')
  @ApiOperation({
    summary: 'Replay rebuild: reset read models and replay event stream',
    description:
      'Completely rebuilds read-models (kpi_projections, daily_metrics) from historical event logs without modifying business services.',
  })
  @ApiResponse({
    status: 200,
    description: 'Replay rebuild completed successfully.',
  })
  async rebuildProjections(@Body() options: RebuildOptionsDto) {
    return this.consumerService.rebuildProjections(options);
  }
}
