import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { EventLogQueryDto } from './dto/event-log-query.dto.js';
import {
  EventLogService,
  type EventLogItem,
  type EventLogListResult,
} from './event-log.service.js';

const ACCESS_NOTE =
  'Accessible only to Admin and Support Staff (privilege-based RBAC). Event logs are immutable: no update or delete endpoint exists.';

/**
 * Admin event-log query API (NEB-72). Read-only by design; rows are written
 * automatically by the event-log consumer and the publisher wrapper.
 */
@ApiTags('Event Logs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('event-logs')
export class EventLogController {
  constructor(private readonly eventLogs: EventLogService) {}

  @Get()
  @RequirePrivileges('EVENT_LOG.VIEW')
  @ApiOperation({
    summary: 'List event logs',
    description:
      'Search, filter, sort and paginate recorded event logs. Sorted by createdAt DESC (newest first) by default. When no row matches, the response data carries empty=true and message="No Data". ' +
      ACCESS_NOTE,
  })
  @ApiResponse({
    status: 200,
    description:
      'Paginated event log list. data: { items, pagination: { page, limit, total, totalPages }, empty, message? }.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid query parameters (validation error).',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege EVENT_LOG.VIEW (only Admin and Support Staff hold it).',
  })
  @ApiResponse({
    status: 404,
    description:
      'Not applicable to the collection endpoint: an empty result returns 200 with empty=true and message="No Data". Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: event logs are immutable and this endpoint has no write side effects. Documented per API convention.',
  })
  async list(@Query() query: EventLogQueryDto): Promise<EventLogListResult> {
    return this.eventLogs.list(query);
  }

  @Get(':id')
  @RequirePrivileges('EVENT_LOG.VIEW_DETAIL')
  @ApiOperation({
    summary: 'Get one event log detail',
    description:
      'Returns the full stored (masked) event content of a single log row. ' +
      ACCESS_NOTE,
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    description: 'Event log row id.',
  })
  @ApiResponse({ status: 200, description: 'Event log detail.' })
  @ApiResponse({ status: 400, description: 'Id is not a valid UUID.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description:
      'Token valid but missing privilege EVENT_LOG.VIEW_DETAIL (only Admin and Support Staff hold it).',
  })
  @ApiResponse({ status: 404, description: 'Event log row not found.' })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: event logs are immutable and this endpoint has no write side effects. Documented per API convention.',
  })
  async detail(@Param('id', ParseUUIDPipe) id: string): Promise<EventLogItem> {
    return this.eventLogs.detail(id);
  }
}
