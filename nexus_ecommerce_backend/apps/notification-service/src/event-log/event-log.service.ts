import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { EventEnvelope } from '@nexus/event-bus';
import { Brackets, DataSource, type EntityManager } from 'typeorm';
import { EventLogEntity } from '../database/entities/notification.entities.js';
import {
  EVENT_LOG_ACTIONS,
  EVENT_LOG_OPERATOR,
  type EventLogAction,
} from './event-log.constants.js';
import { describePersistError } from './event-log-error.js';
import { maskEventLogMessage } from './event-log-masking.js';
import {
  type EventLogQueryDto,
  type EventLogSortField,
} from './dto/event-log-query.dto.js';

/** Page size convention follows the identity-service user list: 10 per page. */
export const DEFAULT_EVENT_LOG_PAGE_SIZE = 10;

export interface EventLogItem {
  id: string;
  action: EventLogAction;
  eventType: string;
  eventId: string;
  traceId: string | null;
  operator: string;
  /** Stored event content with sensitive fields masked. */
  message: Record<string, unknown>;
  createdAt: string;
}

export interface EventLogListResult {
  items: EventLogItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  empty: boolean;
  /** Present with value "No Data" when the result set is empty. */
  message?: 'No Data';
}

/** Whitelist mapping of sortable DTO fields to entity properties. */
const SORT_PROPERTIES: Record<EventLogSortField, string> = {
  createdAt: 'log.createdAt',
  eventType: 'log.eventType',
  action: 'log.action',
  operator: 'log.operator',
  eventId: 'log.eventId',
};

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function toEventLogItem(row: EventLogEntity): EventLogItem {
  return {
    id: row.id,
    action: row.action as EventLogAction,
    eventType: row.eventType,
    eventId: row.eventId,
    traceId: row.traceId,
    operator: row.operator,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Event log store (NEB-72).
 *
 * Write side:
 * - recordReceive: used by the dedicated event-log consumer. Throws on DB
 *   failure so the caller can retry / dead-letter the message — a log write
 *   failure is never acked-and-dropped.
 * - recordPublish: used by the publisher wrapper after a confirmed publish.
 *   Never throws: logging must not turn a successful publish into a failure.
 *
 * Idempotency: UNIQUE (event_id, action) + ON CONFLICT DO NOTHING, so
 * redelivered messages never create duplicate rows.
 *
 * Rows are immutable: this service exposes no update or delete path.
 */
@Injectable()
export class EventLogService {
  private readonly logger = new Logger(EventLogService.name);

  // DataSource must be a value import: emitDecoratorMetadata needs the
  // runtime class for NestJS constructor injection.
  constructor(private readonly db: DataSource) {}

  async recordReceive(envelope: EventEnvelope): Promise<{ created: boolean }> {
    return this.insert('RECEIVE', envelope);
  }

  async recordPublish(envelope: EventEnvelope): Promise<{ created: boolean }> {
    try {
      return await this.insert('PUBLISH', envelope);
    } catch (error) {
      // Never propagate: the publish itself already succeeded. The error is
      // sanitized — raw database errors may embed statement parameters.
      this.logger.error(
        `Event log write failed for PUBLISH eventId=${envelope.eventId} eventType=${envelope.eventType}: ${describePersistError(error)}`,
      );
      return { created: false };
    }
  }

  /**
   * PUBLISH row written INSIDE an open transaction (NEB-77 outbox relay): the
   * log entry and the outbox row marking commit together, so the log records a
   * publish only once RabbitMQ confirmed it.
   *
   * Unlike `recordPublish` this variant PROPAGATES errors. Inside a PostgreSQL
   * transaction a swallowed statement error leaves the transaction aborted and
   * the commit would fail with an unrelated message; letting it throw rolls the
   * transaction back cleanly and the relay retries the row later (the event is
   * then published at-least-once, and UNIQUE (event_id, action) keeps the log
   * row single).
   */
  async recordPublishInTransaction(
    manager: EntityManager,
    envelope: EventEnvelope,
  ): Promise<{ created: boolean }> {
    return this.insert('PUBLISH', envelope, manager);
  }

  private async insert(
    action: EventLogAction,
    envelope: EventEnvelope,
    manager?: EntityManager,
  ): Promise<{ created: boolean }> {
    // Both DataSource and EntityManager expose query(); using the DataSource
    // directly keeps the non-transactional path byte-identical to NEB-72.
    const runner: {
      query: (sql: string, params?: unknown[]) => Promise<unknown>;
    } = manager ?? this.db;
    const rows = (await runner.query(
      `INSERT INTO event_logs (action, event_type, event_id, trace_id, operator, message)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (event_id, action) DO NOTHING
       RETURNING id`,
      [
        action,
        envelope.eventType,
        envelope.eventId,
        envelope.traceId ?? null,
        EVENT_LOG_OPERATOR,
        maskEventLogMessage(envelope as unknown as Record<string, unknown>),
      ],
    )) as unknown[];
    return { created: rows.length > 0 };
  }

  async list(query: EventLogQueryDto): Promise<EventLogListResult> {
    const page = query.page ?? 1;
    const limit = query.limit ?? DEFAULT_EVENT_LOG_PAGE_SIZE;

    const qb = this.db.createQueryBuilder(EventLogEntity, 'log');

    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      qb.andWhere(
        new Brackets((w) => {
          w.where('log.event_type ILIKE :search', { search: pattern })
            .orWhere('log.operator ILIKE :search')
            .orWhere('log.trace_id ILIKE :search')
            .orWhere('CAST(log.event_id AS text) ILIKE :search');
        }),
      );
    }
    if (query.eventType) {
      qb.andWhere('log.event_type = :eventType', {
        eventType: query.eventType,
      });
    }
    if (query.action && EVENT_LOG_ACTIONS.includes(query.action)) {
      qb.andWhere('log.action = :action', { action: query.action });
    }
    if (query.traceId) {
      qb.andWhere('log.trace_id = :traceId', { traceId: query.traceId });
    }
    if (query.from) {
      qb.andWhere('log.created_at >= :from', { from: query.from });
    }
    if (query.to) {
      qb.andWhere('log.created_at <= :to', { to: query.to });
    }

    const sortProperty = SORT_PROPERTIES[query.sortBy ?? 'createdAt'];
    const sortDirection = query.sortOrder === 'ASC' ? 'ASC' : 'DESC';
    qb.orderBy(sortProperty, sortDirection).addOrderBy('log.id', 'ASC');
    qb.skip((page - 1) * limit).take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const items = rows.map(toEventLogItem);
    const empty = items.length === 0;
    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      empty,
      ...(empty ? { message: 'No Data' as const } : {}),
    };
  }

  async detail(id: string): Promise<EventLogItem> {
    const row = await this.db
      .getRepository(EventLogEntity)
      .findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException({
        code: 'EVENT_LOG_NOT_FOUND',
        message: `Event log "${id}" not found.`,
      });
    }
    return toEventLogItem(row);
  }
}
