import { NotFoundException } from '@nestjs/common';
import { Brackets, type DataSource } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@nexus/event-bus';
import { EventLogEntity } from '../database/entities/notification.entities.js';
import type { EventLogQueryDto } from './dto/event-log-query.dto.js';
import { EventLogService } from './event-log.service.js';

function envelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
    eventType: 'OrderPaid',
    eventVersion: 1,
    producer: 'commerce-service',
    timestamp: '2026-11-01T08:00:00.000Z',
    traceId: 'trace-1',
    payload: { orderId: 'ORD-1' },
    ...overrides,
  } as EventEnvelope;
}

interface FakeQueryBuilder {
  andWhere: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  addOrderBy: ReturnType<typeof vi.fn>;
  skip: ReturnType<typeof vi.fn>;
  take: ReturnType<typeof vi.fn>;
  getManyAndCount: ReturnType<typeof vi.fn>;
}

function buildDataSource(options: {
  queryResult?: unknown[];
  queryError?: Error;
  rows?: EventLogEntity[];
  total?: number;
  findOneResult?: EventLogEntity | null;
}): {
  db: DataSource;
  qb: FakeQueryBuilder;
  query: ReturnType<typeof vi.fn>;
  findOne: ReturnType<typeof vi.fn>;
} {
  const qb = {} as FakeQueryBuilder;
  const andWhere = vi.fn(() => qb);
  const orderBy = vi.fn(() => qb);
  const addOrderBy = vi.fn(() => qb);
  const skip = vi.fn(() => qb);
  const take = vi.fn(() => qb);
  const getManyAndCount = vi.fn(async () => [
    options.rows ?? [],
    options.total ?? 0,
  ]);
  Object.assign(qb, {
    andWhere,
    orderBy,
    addOrderBy,
    skip,
    take,
    getManyAndCount,
  });

  const query = vi.fn(async () => {
    if (options.queryError) throw options.queryError;
    return options.queryResult ?? [];
  });
  const findOne = vi.fn(async () => options.findOneResult ?? null);
  const db = {
    query,
    createQueryBuilder: vi.fn(() => qb),
    getRepository: vi.fn(() => ({ findOne })),
  } as unknown as DataSource;
  return {
    db,
    qb: { andWhere, orderBy, addOrderBy, skip, take, getManyAndCount },
    query,
    findOne,
  };
}

function row(overrides: Partial<EventLogEntity> = {}): EventLogEntity {
  return {
    id: 'b7e6c2a1-4a2f-4a5e-9f1a-0c5d6e7f8a9b',
    action: 'RECEIVE',
    eventType: 'OrderPaid',
    eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
    traceId: 'trace-1',
    operator: 'notification-service',
    message: { payload: { orderId: 'ORD-1' } },
    createdAt: new Date('2026-11-01T08:00:05.000Z'),
    ...overrides,
  } as EventLogEntity;
}

describe('EventLogService write side', () => {
  let service: EventLogService;
  let query: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const built = buildDataSource({ queryResult: [{ id: 'row-1' }] });
    service = new EventLogService(built.db);
    query = built.query;
  });

  it('recordReceive inserts a RECEIVE row with masked content and returns created=true', async () => {
    const result = await service.recordReceive(
      envelope({
        payload: {
          orderId: 'ORD-1',
          buyerEmail: 'buyer@example.com',
          accessToken: 'jwt-value',
        } as never,
      }),
    );
    expect(result).toEqual({ created: true });
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO event_logs');
    expect(sql).toContain('ON CONFLICT (event_id, action) DO NOTHING');
    expect(params[0]).toBe('RECEIVE');
    expect(params[1]).toBe('OrderPaid');
    expect(params[2]).toBe('2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21');
    expect(params[3]).toBe('trace-1');
    expect(params[4]).toBe('notification-service');
    const message = params[5] as Record<string, unknown>;
    const payload = message.payload as Record<string, unknown>;
    expect(payload.orderId).toBe('ORD-1');
    expect(payload.buyerEmail).toBe('[REDACTED]');
    expect(payload.accessToken).toBe('[REDACTED]');
    expect(message.producer).toBe('commerce-service');
  });

  it('recordReceive reports created=false when the row already exists (ON CONFLICT)', async () => {
    const built = buildDataSource({ queryResult: [] });
    const duplicateService = new EventLogService(built.db);
    await expect(duplicateService.recordReceive(envelope())).resolves.toEqual({
      created: false,
    });
  });

  it('recordReceive throws on DB failure so the consumer can retry/DLQ', async () => {
    const built = buildDataSource({
      queryError: new Error('connect ECONNREFUSED'),
    });
    const failing = new EventLogService(built.db);
    await expect(failing.recordReceive(envelope())).rejects.toThrow(
      'connect ECONNREFUSED',
    );
  });

  it('recordPublish inserts a PUBLISH row and never throws on DB failure', async () => {
    const result = await service.recordPublish(envelope());
    expect(result).toEqual({ created: true });
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe('PUBLISH');

    const built = buildDataSource({ queryError: new Error('disk full') });
    const failing = new EventLogService(built.db);
    await expect(failing.recordPublish(envelope())).resolves.toEqual({
      created: false,
    });
  });
});

describe('EventLogService.list', () => {
  it('defaults: newest first, page 1, limit 10, identity-style pagination shape', async () => {
    const built = buildDataSource({ rows: [row()], total: 1 });
    const service = new EventLogService(built.db);
    const result = await service.list({} as EventLogQueryDto);

    expect(built.qb.orderBy).toHaveBeenCalledWith('log.createdAt', 'DESC');
    expect(built.qb.skip).toHaveBeenCalledWith(0);
    expect(built.qb.take).toHaveBeenCalledWith(10);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      action: 'RECEIVE',
      eventType: 'OrderPaid',
      operator: 'notification-service',
      createdAt: '2026-11-01T08:00:05.000Z',
    });
    expect(result.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
    expect(result.empty).toBe(false);
    expect(result.message).toBeUndefined();
  });

  it('returns message "No Data" and empty=true when nothing matches', async () => {
    const built = buildDataSource({ rows: [], total: 0 });
    const service = new EventLogService(built.db);
    const result = await service.list({ eventType: 'BidPlaced' });
    expect(result).toMatchObject({
      items: [],
      empty: true,
      message: 'No Data',
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });
  });

  it('applies search, filters, custom sort and pagination', async () => {
    const built = buildDataSource({ rows: [], total: 0 });
    const service = new EventLogService(built.db);
    await service.list({
      search: 'order',
      eventType: 'OrderPaid',
      action: 'RECEIVE',
      traceId: 'trace-9',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-02T00:00:00.000Z',
      sortBy: 'eventType',
      sortOrder: 'ASC',
      page: 3,
      limit: 10,
    });

    // search (Brackets) + 5 exact filters
    expect(built.qb.andWhere).toHaveBeenCalledTimes(6);
    expect(built.qb.andWhere.mock.calls[0][0]).toBeInstanceOf(Brackets);
    expect(built.qb.orderBy).toHaveBeenCalledWith('log.eventType', 'ASC');
    expect(built.qb.skip).toHaveBeenCalledWith(20);
    expect(built.qb.take).toHaveBeenCalledWith(10);
  });

  it('ignores an unknown action value instead of filtering on it', async () => {
    const built = buildDataSource({ rows: [], total: 0 });
    const service = new EventLogService(built.db);
    await service.list({ action: 'DELETE' as never });
    expect(built.qb.andWhere).not.toHaveBeenCalled();
  });
});

describe('EventLogService.detail', () => {
  it('maps a found row to the item shape', async () => {
    const built = buildDataSource({ findOneResult: row() });
    const service = new EventLogService(built.db);
    const item = await service.detail(row().id);
    expect(built.findOne).toHaveBeenCalledWith({ where: { id: item.id } });
    expect(item).toMatchObject({
      id: 'b7e6c2a1-4a2f-4a5e-9f1a-0c5d6e7f8a9b',
      action: 'RECEIVE',
      eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
      traceId: 'trace-1',
    });
  });

  it('throws NotFoundException when the row does not exist', async () => {
    const built = buildDataSource({ findOneResult: null });
    const service = new EventLogService(built.db);
    await expect(service.detail('missing-id')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
