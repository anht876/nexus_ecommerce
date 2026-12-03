import { Injectable, NotFoundException } from '@nestjs/common';
// DataSource must be a value import: emitDecoratorMetadata needs the runtime
// class for NestJS constructor injection.
import { DataSource } from 'typeorm';
import { NotificationEntity } from '../database/entities/notification.entities.js';
import type { NotificationHistoryQueryDto } from './dto/notification-history-query.dto.js';

/**
 * Notification history (NEB-73, requirements 3-4).
 *
 * The history IS the notifications table: type, title/content, sent_at,
 * status, read_at are stored per row at creation/delivery time, so this
 * service is read-and-mark only — it never creates or deletes rows (the SRS
 * requires viewing history; delete/archive is out of scope).
 *
 * Ownership: every query is scoped by user_id = the access-token subject, so
 * a user can only ever see their own notifications. A notification belonging
 * to another user is answered with the same 404 as a nonexistent id (no
 * existence leak).
 */

export const DEFAULT_HISTORY_PAGE_SIZE = 10;

export interface NotificationHistoryItem {
  id: string;
  type: string;
  channel: string;
  status: string;
  title: string | null;
  content: string;
  /** When the provider accepted the notification; null until SENT. */
  sentAt: string | null;
  /** When the user marked it read; null while unread. */
  readAt: string | null;
  createdAt: string;
}

export interface NotificationHistoryListResult {
  items: NotificationHistoryItem[];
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

export interface UnreadCountResult {
  unreadCount: number;
}

export interface MarkAllReadResult {
  updated: number;
}

const HISTORY_COLUMNS = `id, user_id, type, channel, status, title, content, sent_at, read_at, created_at`;

interface HistoryRow {
  id: string;
  user_id: string | null;
  type: string;
  channel: string;
  status: string;
  title: string | null;
  content: string;
  sent_at: Date | null;
  read_at: Date | null;
  created_at: Date;
}

function toHistoryItem(row: HistoryRow): NotificationHistoryItem {
  return {
    id: row.id,
    type: row.type,
    channel: row.channel,
    status: row.status,
    title: row.title,
    content: row.content,
    sentAt: row.sent_at ? row.sent_at.toISOString() : null,
    readAt: row.read_at ? row.read_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

/** Same mapping for entity rows returned by the QueryBuilder (camelCase). */
function entityToHistoryItem(row: NotificationEntity): NotificationHistoryItem {
  return {
    id: row.id,
    type: row.type,
    channel: row.channel,
    status: row.status,
    title: row.title,
    content: row.content,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class NotificationHistoryService {
  constructor(private readonly db: DataSource) {}

  async list(
    userId: string,
    query: NotificationHistoryQueryDto,
  ): Promise<NotificationHistoryListResult> {
    const page = query.page ?? 1;
    const limit = query.limit ?? DEFAULT_HISTORY_PAGE_SIZE;

    const qb = this.db.createQueryBuilder(NotificationEntity, 'n');
    qb.andWhere('n.user_id = :userId', { userId });
    if (query.type) {
      qb.andWhere('n.type = :type', { type: query.type });
    }
    if (query.channel) {
      qb.andWhere('n.channel = :channel', { channel: query.channel });
    }
    if (query.status) {
      qb.andWhere('n.status = :status', { status: query.status });
    }
    if (query.unreadOnly === 'true') {
      qb.andWhere('n.read_at IS NULL');
    }
    if (query.from) {
      qb.andWhere('n.created_at >= :from', { from: query.from });
    }
    if (query.to) {
      qb.andWhere('n.created_at <= :to', { to: query.to });
    }
    qb.orderBy('n.created_at', 'DESC').addOrderBy('n.id', 'ASC');
    qb.skip((page - 1) * limit).take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const items = rows.map(entityToHistoryItem);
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

  async unreadCount(userId: string): Promise<UnreadCountResult> {
    const rows = (await this.db.query(
      `SELECT COUNT(*)::int AS count
       FROM notifications
       WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    )) as Array<{ count: number }>;
    return { unreadCount: rows[0]?.count ?? 0 };
  }

  /**
   * Marks one notification read. Idempotent: an already-read notification
   * returns 200 with its existing readAt. 404 for unknown ids AND for ids
   * owned by another user (same answer, no existence leak).
   */
  async markRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationHistoryItem> {
    // The postgres driver returns [rows, rowCount] for UPDATE statements
    // (raw.rows only for SELECT), hence the tuple destructuring.
    const [updated] = (await this.db.query(
      `UPDATE notifications
       SET read_at = now(), updated_at = now()
       WHERE id = $1 AND user_id = $2 AND read_at IS NULL
       RETURNING ${HISTORY_COLUMNS}`,
      [notificationId, userId],
    )) as [HistoryRow[], number];
    if (updated.length > 0) return toHistoryItem(updated[0]);

    // Either already read (idempotent success) or not owned/not found (404).
    const existing = (await this.db.query(
      `SELECT ${HISTORY_COLUMNS}
       FROM notifications
       WHERE id = $1 AND user_id = $2`,
      [notificationId, userId],
    )) as HistoryRow[];
    if (existing.length > 0) return toHistoryItem(existing[0]);
    throw new NotFoundException({
      code: 'NOTIFICATION_NOT_FOUND',
      message: `Notification "${notificationId}" not found.`,
    });
  }

  /** Marks every unread notification of the user read; returns the count. */
  async markAllRead(userId: string): Promise<MarkAllReadResult> {
    // [rows, rowCount] tuple from the driver for UPDATE (see markRead).
    const [rows] = (await this.db.query(
      `UPDATE notifications
       SET read_at = now(), updated_at = now()
       WHERE user_id = $1 AND read_at IS NULL
       RETURNING id`,
      [userId],
    )) as [Array<{ id: string }>, number];
    return { updated: rows.length };
  }
}
