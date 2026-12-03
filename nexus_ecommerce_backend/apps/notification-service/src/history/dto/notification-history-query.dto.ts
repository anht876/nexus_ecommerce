import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, Max, Min } from 'class-validator';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
} from '../../preferences/preference.constants.js';

/** notifications.status CHECK values (InitNotificationSchema migration). */
export const NOTIFICATION_HISTORY_STATUSES = [
  'PENDING',
  'SENT',
  'DELIVERED',
  'FAILED',
  'BOUNCED',
] as const;
export type NotificationHistoryStatus =
  (typeof NOTIFICATION_HISTORY_STATUSES)[number];

/**
 * Query contract of GET /notifications (NEB-73). Pagination naming follows
 * the repo convention (event-log / identity-service list DTOs). `unreadOnly`
 * is a query-string enum ('true' | 'false') on purpose: the global
 * ValidationPipe uses enableImplicitConversion, and Boolean('false') === true
 * would silently invert the filter.
 */
export class NotificationHistoryQueryDto {
  @ApiPropertyOptional({
    enum: NOTIFICATION_TYPES,
    example: 'AUCTION_WON',
    description: 'Filter by notification type (stable NEB-74 type keys).',
  })
  @IsOptional()
  @IsIn(NOTIFICATION_TYPES)
  type?: (typeof NOTIFICATION_TYPES)[number];

  @ApiPropertyOptional({
    enum: NOTIFICATION_CHANNELS,
    example: 'PUSH',
    description: 'Filter by delivery channel.',
  })
  @IsOptional()
  @IsIn(NOTIFICATION_CHANNELS)
  channel?: (typeof NOTIFICATION_CHANNELS)[number];

  @ApiPropertyOptional({
    enum: NOTIFICATION_HISTORY_STATUSES,
    example: 'SENT',
    description:
      'Filter by delivery status. PENDING = awaiting send/retry, SENT = provider accepted, DELIVERED/BOUNCED = email webhook outcome, FAILED = terminal failure.',
  })
  @IsOptional()
  @IsIn(NOTIFICATION_HISTORY_STATUSES)
  status?: NotificationHistoryStatus;

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    example: 'true',
    description: "When 'true', only unread notifications (read_at IS NULL).",
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  unreadOnly?: 'true' | 'false';

  @ApiPropertyOptional({
    example: '2026-11-01T00:00:00.000Z',
    description:
      'Only notifications created at or after this ISO 8601 UTC time.',
  })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-11-30T23:59:59.999Z',
    description:
      'Only notifications created at or before this ISO 8601 UTC time.',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    description: '1-based page number. Defaults to 1.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    example: 10,
    default: 10,
    minimum: 1,
    maximum: 100,
    description:
      'Page size. Defaults to 10 (list convention across services), maximum 100.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
