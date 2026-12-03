import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { EVENT_LOG_ACTIONS } from '../event-log.constants.js';

export const EVENT_LOG_SORT_FIELDS = [
  'createdAt',
  'eventType',
  'action',
  'operator',
  'eventId',
] as const;
export type EventLogSortField = (typeof EVENT_LOG_SORT_FIELDS)[number];

/**
 * Query contract of GET /event-logs (NEB-72). Pagination/sort naming follows
 * the repo convention (identity-service user list DTO).
 */
export class EventLogQueryDto {
  @ApiPropertyOptional({
    example: 'OrderPaid',
    maxLength: 200,
    description:
      'Case-insensitive partial match on eventType, operator, eventId or traceId.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    example: 'OrderPaid',
    description: 'Filter by exact event type.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  eventType?: string;

  @ApiPropertyOptional({
    enum: EVENT_LOG_ACTIONS,
    example: 'RECEIVE',
    description: 'Filter by log action: PUBLISH (sent) or RECEIVE (consumed).',
  })
  @IsOptional()
  @IsIn(EVENT_LOG_ACTIONS)
  action?: (typeof EVENT_LOG_ACTIONS)[number];

  @ApiPropertyOptional({
    example: 'trace-6f1c...',
    description: 'Filter by exact trace id.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  traceId?: string;

  @ApiPropertyOptional({
    example: '2026-11-01T00:00:00.000Z',
    description: 'Only logs created at or after this ISO 8601 UTC time.',
  })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-11-30T23:59:59.999Z',
    description: 'Only logs created at or before this ISO 8601 UTC time.',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({
    enum: EVENT_LOG_SORT_FIELDS,
    example: 'createdAt',
    default: 'createdAt',
    description: 'Sort field. Defaults to createdAt.',
  })
  @IsOptional()
  @IsIn(EVENT_LOG_SORT_FIELDS)
  sortBy?: EventLogSortField;

  @ApiPropertyOptional({
    enum: ['ASC', 'DESC'],
    example: 'DESC',
    default: 'DESC',
    description: 'Sort direction. Defaults to DESC (newest first).',
  })
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sortOrder?: 'ASC' | 'DESC';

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
      'Page size. Defaults to 10 (identity-service list convention), maximum 100.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
