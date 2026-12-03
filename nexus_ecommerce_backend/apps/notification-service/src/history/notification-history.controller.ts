import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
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
import type { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { NotificationHistoryQueryDto } from './dto/notification-history-query.dto.js';
import {
  NotificationHistoryService,
  type MarkAllReadResult,
  type NotificationHistoryItem,
  type NotificationHistoryListResult,
  type UnreadCountResult,
} from './notification-history.service.js';

const ACCESS_NOTE =
  'Requires privilege NOTIFICATION.VIEW (all authenticated roles). The user id always comes from the access token: a user only ever sees their own notifications, and an id owned by another user answers 404 like a nonexistent one (no existence leak).';

/**
 * Notification history API for end users (NEB-73, requirement 4): list with
 * filters and pagination, unread count, mark-as-read (one or all). History is
 * view-and-mark only: the SRS defines no delete/archive ("Quản lý thông báo"
 * is NEEDS CONFIRMATION and intentionally not implemented).
 */
@ApiTags('Notification History')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('notifications')
export class NotificationHistoryController {
  constructor(private readonly history: NotificationHistoryService) {}

  @Get()
  @RequirePrivileges('NOTIFICATION.VIEW')
  @ApiOperation({
    summary: 'List my notifications',
    description:
      'Paginated notification history of the authenticated user, newest first. Filters: type, channel, status, unreadOnly, from/to (created_at range). When no row matches, data carries empty=true and message="No Data". ' +
      ACCESS_NOTE,
  })
  @ApiResponse({
    status: 200,
    description:
      'data: { items: [{ id, type, channel, status, title, content, sentAt, readAt, createdAt }], pagination: { page, limit, total, totalPages }, empty, message? }.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid query parameters (validation error).',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description: 'Token valid but missing privilege NOTIFICATION.VIEW.',
  })
  @ApiResponse({
    status: 404,
    description:
      'Not applicable to the collection endpoint: an empty result returns 200 with empty=true and message="No Data". Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: read-only endpoint with no write side effects. Documented per API convention.',
  })
  async list(
    @Req() request: AuthenticatedRequest,
    @Query() query: NotificationHistoryQueryDto,
  ): Promise<NotificationHistoryListResult> {
    return this.history.list(request.user.id, query);
  }

  @Get('unread-count')
  @RequirePrivileges('NOTIFICATION.VIEW')
  @ApiOperation({
    summary: 'Count my unread notifications',
    description:
      'Number of notifications of the authenticated user with read_at IS NULL. ' +
      ACCESS_NOTE,
  })
  @ApiResponse({ status: 200, description: 'data: { unreadCount }.' })
  @ApiResponse({
    status: 400,
    description:
      'Not applicable: this endpoint accepts no client-supplied parameters. Documented per API convention.',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description: 'Token valid but missing privilege NOTIFICATION.VIEW.',
  })
  @ApiResponse({
    status: 404,
    description:
      'Not applicable: the resource is the caller’s own counter. Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: read-only endpoint with no write side effects. Documented per API convention.',
  })
  async unreadCount(
    @Req() request: AuthenticatedRequest,
  ): Promise<UnreadCountResult> {
    return this.history.unreadCount(request.user.id);
  }

  @Post(':id/read')
  @HttpCode(200)
  @RequirePrivileges('NOTIFICATION.VIEW')
  @ApiOperation({
    summary: 'Mark one notification read',
    description:
      'Sets read_at on one of the caller’s notifications. Idempotent: marking an already-read notification returns 200 with its existing readAt. ' +
      ACCESS_NOTE,
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    description: 'Notification id.',
  })
  @ApiResponse({ status: 200, description: 'The (now) read notification.' })
  @ApiResponse({ status: 400, description: 'Id is not a valid UUID.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description: 'Token valid but missing privilege NOTIFICATION.VIEW.',
  })
  @ApiResponse({
    status: 404,
    description:
      'Notification not found or owned by another user (same answer, no existence leak).',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: the update is an idempotent read-mark. Documented per API convention.',
  })
  async markRead(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<NotificationHistoryItem> {
    return this.history.markRead(request.user.id, id);
  }

  @Post('read-all')
  @HttpCode(200)
  @RequirePrivileges('NOTIFICATION.VIEW')
  @ApiOperation({
    summary: 'Mark all my notifications read',
    description:
      'Sets read_at on every unread notification of the authenticated user; data.updated reports how many rows changed (0 when nothing was unread). ' +
      ACCESS_NOTE,
  })
  @ApiResponse({ status: 200, description: 'data: { updated }.' })
  @ApiResponse({
    status: 400,
    description:
      'Not applicable: this endpoint accepts no client-supplied parameters. Documented per API convention.',
  })
  @ApiResponse({ status: 401, description: 'Missing or invalid access token.' })
  @ApiResponse({
    status: 403,
    description: 'Token valid but missing privilege NOTIFICATION.VIEW.',
  })
  @ApiResponse({
    status: 404,
    description:
      'Not applicable: bulk operation on the caller’s own notifications. Documented per API convention.',
  })
  @ApiResponse({
    status: 409,
    description:
      'Not applicable: the update is idempotent. Documented per API convention.',
  })
  async markAllRead(
    @Req() request: AuthenticatedRequest,
  ): Promise<MarkAllReadResult> {
    return this.history.markAllRead(request.user.id);
  }
}
