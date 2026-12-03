import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { NotificationEntity } from '../database/entities/notification.entities.js';
import type { NotificationHistoryQueryDto } from './dto/notification-history-query.dto.js';
import { NotificationHistoryService } from './notification-history.service.js';

const USER_ID = '4b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21';
const NOTIFICATION_ID = 'b7e6c2a1-4a2f-4a5e-9f1a-0c5d6e7f8a9b';

function entityRow(overrides: Partial<NotificationEntity> = {}) {
  return {
    id: NOTIFICATION_ID,
    userId: USER_ID,
    type: 'AUCTION_ACTIVITY',
    channel: 'PUSH',
    status: 'SENT',
    title: 'Bạn đã bị vượt giá',
    content: 'Bạn vừa bị vượt giá ở phiên đấu giá ...',
    sourceEventId: null,
    traceId: 'trace-1',
    sentAt: new Date('2026-11-01T08:00:05.000Z'),
    readAt: null,
    createdAt: new Date('2026-11-01T08:00:00.000Z'),
    updatedAt: new Date('2026-11-01T08:00:05.000Z'),
    ...overrides,
  } as NotificationEntity;
}

interface FakeQb {
  andWhere: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  addOrderBy: ReturnType<typeof vi.fn>;
  skip: ReturnType<typeof vi.fn>;
  take: ReturnType<typeof vi.fn>;
  getManyAndCount: ReturnType<typeof vi.fn>;
}

function buildDb(options: {
  rows?: NotificationEntity[];
  total?: number;
  /** Sequential results for db.query (markRead: [update, select]). */
  queryResults?: unknown[][];
}) {
  const qb = {} as FakeQb;
  const andWhere = vi.fn(() => qb);
  Object.assign(qb, {
    andWhere,
    orderBy: vi.fn(() => qb),
    addOrderBy: vi.fn(() => qb),
    skip: vi.fn(() => qb),
    take: vi.fn(() => qb),
    getManyAndCount: vi.fn(async () => [
      options.rows ?? [],
      options.total ?? 0,
    ]),
  });
  const results = options.queryResults ?? [];
  let call = 0;
  const query = vi.fn(async () => results[call++] ?? []);
  const db = {
    query,
    createQueryBuilder: vi.fn(() => qb),
  } as unknown as DataSource;
  return { db, qb, andWhere, query };
}

describe('NotificationHistoryService.list', () => {
  it('scopes every query to the requesting user and paginates newest first', async () => {
    const { db, andWhere, qb } = buildDb({ rows: [], total: 0 });
    const service = new NotificationHistoryService(db);

    await service.list(USER_ID, {});

    expect(andWhere.mock.calls[0]).toEqual([
      'n.user_id = :userId',
      { userId: USER_ID },
    ]);
    expect(qb.orderBy).toHaveBeenCalledWith('n.created_at', 'DESC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('n.id', 'ASC');
    expect(qb.skip).toHaveBeenCalledWith(0);
    expect(qb.take).toHaveBeenCalledWith(10);
  });

  it('applies type, channel, status, unreadOnly and date-range filters', async () => {
    const { db, andWhere } = buildDb({ rows: [], total: 0 });
    const service = new NotificationHistoryService(db);
    const query: NotificationHistoryQueryDto = {
      type: 'PAYMENT',
      channel: 'EMAIL',
      status: 'SENT',
      unreadOnly: 'true',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T23:59:59.999Z',
    };

    await service.list(USER_ID, query);

    const clauses = andWhere.mock.calls.map((call) => call[0]);
    expect(clauses).toEqual([
      'n.user_id = :userId',
      'n.type = :type',
      'n.channel = :channel',
      'n.status = :status',
      'n.read_at IS NULL',
      'n.created_at >= :from',
      'n.created_at <= :to',
    ]);
  });

  it('does not filter unread when unreadOnly is "false"', async () => {
    const { db, andWhere } = buildDb({ rows: [], total: 0 });
    const service = new NotificationHistoryService(db);

    await service.list(USER_ID, { unreadOnly: 'false' });

    const clauses = andWhere.mock.calls.map((call) => call[0]);
    expect(clauses).toEqual(['n.user_id = :userId']);
  });

  it('computes skip from page/limit and maps entities to ISO-string items', async () => {
    const { db, qb } = buildDb({
      rows: [entityRow()],
      total: 25,
    });
    const service = new NotificationHistoryService(db);

    const result = await service.list(USER_ID, { page: 3, limit: 10 });

    expect(qb.skip).toHaveBeenCalledWith(20);
    expect(result.pagination).toEqual({
      page: 3,
      limit: 10,
      total: 25,
      totalPages: 3,
    });
    expect(result.empty).toBe(false);
    expect(result.items[0]).toEqual({
      id: NOTIFICATION_ID,
      type: 'AUCTION_ACTIVITY',
      channel: 'PUSH',
      status: 'SENT',
      title: 'Bạn đã bị vượt giá',
      content: 'Bạn vừa bị vượt giá ở phiên đấu giá ...',
      sentAt: '2026-11-01T08:00:05.000Z',
      readAt: null,
      createdAt: '2026-11-01T08:00:00.000Z',
    });
  });

  it('returns empty=true with message "No Data" when nothing matches', async () => {
    const { db } = buildDb({ rows: [], total: 0 });
    const service = new NotificationHistoryService(db);

    const result = await service.list(USER_ID, {});

    expect(result.empty).toBe(true);
    expect(result.message).toBe('No Data');
    expect(result.items).toEqual([]);
  });
});

describe('NotificationHistoryService.unreadCount', () => {
  it('counts only rows of the user with read_at IS NULL', async () => {
    const { db, query } = buildDb({ queryResults: [[{ count: 3 }]] });
    const service = new NotificationHistoryService(db);

    await expect(service.unreadCount(USER_ID)).resolves.toEqual({
      unreadCount: 3,
    });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('WHERE user_id = $1 AND read_at IS NULL');
    expect(params).toEqual([USER_ID]);
  });

  it('returns 0 when the count query yields no row', async () => {
    const { db } = buildDb({ queryResults: [[]] });
    const service = new NotificationHistoryService(db);
    await expect(service.unreadCount(USER_ID)).resolves.toEqual({
      unreadCount: 0,
    });
  });
});

describe('NotificationHistoryService.markRead', () => {
  const rawRow = {
    id: NOTIFICATION_ID,
    user_id: USER_ID,
    type: 'PAYMENT',
    channel: 'EMAIL',
    status: 'SENT',
    title: 'Thanh toán thành công',
    content: 'Đơn hàng ORD-1 ...',
    sent_at: new Date('2026-11-01T08:00:05.000Z'),
    read_at: new Date('2026-11-02T09:00:00.000Z'),
    created_at: new Date('2026-11-01T08:00:00.000Z'),
  };

  it('sets read_at atomically for an owned unread notification', async () => {
    // The driver returns a [rows, rowCount] tuple for UPDATE statements.
    const { db, query } = buildDb({ queryResults: [[[rawRow], 1]] });
    const service = new NotificationHistoryService(db);

    const item = await service.markRead(USER_ID, NOTIFICATION_ID);

    expect(item.readAt).toBe('2026-11-02T09:00:00.000Z');
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('SET read_at = now()');
    expect(sql).toContain('WHERE id = $1 AND user_id = $2 AND read_at IS NULL');
    expect(params).toEqual([NOTIFICATION_ID, USER_ID]);
    // Ownership resolved in the UPDATE itself: no second query needed.
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('is idempotent: an already-read notification returns its existing readAt', async () => {
    // UPDATE affects nothing (already read), the scoped SELECT finds the row.
    const { db, query } = buildDb({ queryResults: [[[], 0], [rawRow]] });
    const service = new NotificationHistoryService(db);

    const item = await service.markRead(USER_ID, NOTIFICATION_ID);

    expect(item.readAt).toBe('2026-11-02T09:00:00.000Z');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('answers 404 for an unknown id and for an id owned by another user alike', async () => {
    // UPDATE affects nothing and the scoped SELECT finds nothing: another
    // user's row is invisible, so both cases produce the same 404. Four
    // results: (UPDATE, SELECT) for each of the two markRead calls.
    const { db } = buildDb({ queryResults: [[[], 0], [], [[], 0], []] });
    const service = new NotificationHistoryService(db);

    await expect(
      service.markRead(USER_ID, randomOtherId()),
    ).rejects.toMatchObject({
      status: 404,
      response: { code: 'NOTIFICATION_NOT_FOUND' },
    });
    await expect(
      service.markRead(USER_ID, NOTIFICATION_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

function randomOtherId(): string {
  return '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
}

describe('NotificationHistoryService.markAllRead', () => {
  it('updates only unread rows of the user and reports the count', async () => {
    const { db, query } = buildDb({
      queryResults: [[[{ id: 'n-1' }, { id: 'n-2' }], 2]],
    });
    const service = new NotificationHistoryService(db);

    await expect(service.markAllRead(USER_ID)).resolves.toEqual({
      updated: 2,
    });
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('WHERE user_id = $1 AND read_at IS NULL');
    expect(params).toEqual([USER_ID]);
  });

  it('returns updated=0 when nothing was unread', async () => {
    const { db } = buildDb({ queryResults: [[[], 0]] });
    const service = new NotificationHistoryService(db);
    await expect(service.markAllRead(USER_ID)).resolves.toEqual({
      updated: 0,
    });
  });
});
