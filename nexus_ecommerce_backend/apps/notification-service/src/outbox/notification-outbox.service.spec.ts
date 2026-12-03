import { describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@nexus/event-bus';
import type { DataSource, EntityManager } from 'typeorm';
import {
  NotificationOutboxService,
  toOutboxReasonCode,
} from './notification-outbox.service.js';
import { OUTBOX_STATUS } from './outbox.constants.js';

function envelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventId: '3c7f1e06-9e4b-4c7f-9a10-3b5c7d9e1f23',
    eventType: 'MessageBrokerUnavailable',
    eventVersion: 1,
    producer: 'notification-service',
    timestamp: '2026-11-07T08:00:00.000Z',
    traceId: 'outage-1',
    payload: { brokerId: 'rabbitmq', serviceId: 'notification-service' },
    ...overrides,
  } as EventEnvelope;
}

function buildDb(query = vi.fn(async () => [])) {
  const db = { query } as unknown as DataSource;
  return { db, query };
}

describe('NotificationOutboxService', () => {
  it('enqueues with the domain resolved from the event definition', async () => {
    const { db, query } = buildDb(vi.fn(async () => [{ id: 'row-1' }]));
    const service = new NotificationOutboxService(db);

    await expect(
      service.enqueue(
        envelope({
          eventType: 'MessageBrokerUnavailable',
          eventId: '3c7f1e06-9e4b-4c7f-9a10-3b5c7d9e1f23',
        }),
      ),
    ).resolves.toEqual({ enqueued: true });

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    // system domain, NOT the producer name.
    expect(params[3]).toBe('system');
    expect(params[1]).toBe('MessageBrokerUnavailable');
    expect(params[5]).toBe(OUTBOX_STATUS.PENDING);
    // Idempotent insert: a restart during an outage must not duplicate the row.
    expect(sql).toContain('ON CONFLICT (event_id) DO NOTHING');
    // The envelope is stored as JSON so the relay republishes the exact bytes.
    expect(JSON.parse(params[4] as string).eventId).toBe(
      '3c7f1e06-9e4b-4c7f-9a10-3b5c7d9e1f23',
    );
  });

  it('reports a duplicate enqueue instead of failing', async () => {
    const { db } = buildDb(vi.fn(async () => []));
    const service = new NotificationOutboxService(db);
    await expect(service.enqueue(envelope())).resolves.toEqual({
      enqueued: false,
    });
  });

  it('runs the insert on the caller transaction when one is supplied', async () => {
    const managerQuery = vi.fn(async () => [{ id: 'row-1' }]);
    const dbQuery = vi.fn(async () => []);
    const db = { query: dbQuery } as unknown as DataSource;
    const manager = { query: managerQuery } as unknown as EntityManager;
    const service = new NotificationOutboxService(db);

    await service.enqueue(envelope(), manager);
    expect(managerQuery).toHaveBeenCalledTimes(1);
    expect(dbQuery).not.toHaveBeenCalled();
  });

  it('refuses to enqueue an event with no registered definition', async () => {
    const { db } = buildDb();
    const service = new NotificationOutboxService(db);
    await expect(
      service.enqueue(envelope({ eventType: 'NotARealEvent' })),
    ).rejects.toThrow(/No event definition registered/);
  });

  it('lists pending ids oldest first', async () => {
    const query = vi.fn(async () => [{ id: 'a' }, { id: 'b' }]);
    const service = new NotificationOutboxService({
      query,
    } as unknown as DataSource);
    await expect(service.listPendingIds(10)).resolves.toEqual(['a', 'b']);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('ORDER BY created_at ASC');
    expect(params).toEqual([OUTBOX_STATUS.PENDING, 10]);
  });

  it('claims a row FOR UPDATE SKIP LOCKED and returns null when it is gone', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'row-1',
          event_id: 'e-1',
          event_type: 'NotificationSent',
          event_version: 1,
          domain: 'notification',
          envelope: envelope({ eventType: 'NotificationSent' }),
          status: 'PENDING',
          attempts: 2,
          created_at: new Date('2026-11-07T08:00:00.000Z'),
        },
      ])
      .mockResolvedValueOnce([]);
    const manager = { query } as unknown as EntityManager;
    const service = new NotificationOutboxService({} as unknown as DataSource);

    const row = await service.lockPendingRow('row-1', manager);
    expect(row?.eventId).toBe('e-1');
    expect(row?.attempts).toBe(2);
    const [sql] = query.mock.calls[0] as [string];
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');

    await expect(service.lockPendingRow('row-2', manager)).resolves.toBeNull();
  });

  it('marks published, records a transient failure and parks a permanent one', async () => {
    const dbQuery = vi.fn(async () => []);
    const managerQuery = vi.fn(async () => []);
    const service = new NotificationOutboxService({
      query: dbQuery,
    } as unknown as DataSource);
    const manager = { query: managerQuery } as unknown as EntityManager;

    await service.markPublished('row-1', manager);
    const [publishSql, publishParams] = managerQuery.mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(publishSql).toContain(`status = $2`);
    expect(publishParams[1]).toBe(OUTBOX_STATUS.PUBLISHED);
    expect(publishSql).toContain('published_at = now()');
    expect(publishSql).toContain('last_error = NULL');

    await service.recordTransientFailure('row-1', 'CONNECTION_CLOSED');
    const [transientSql] = dbQuery.mock.calls[0] as [string];
    // No cap: the row must stay PENDING and keep being retried.
    expect(transientSql).toContain('attempts = attempts + 1');
    expect(transientSql).toContain(`AND status = $3`);
    expect(transientSql).not.toContain('FAILED');

    await service.markFailedPermanent('row-2', 'UNKNOWN_EVENT_TYPE');
    const [, permanentParams] = dbQuery.mock.calls[1] as [string, unknown[]];
    expect(permanentParams[1]).toBe(OUTBOX_STATUS.FAILED);
    expect(permanentParams[2]).toBe('UNKNOWN_EVENT_TYPE');
  });

  it('counts rows by status', async () => {
    const query = vi.fn(async () => [{ count: 4 }]);
    const service = new NotificationOutboxService({
      query,
    } as unknown as DataSource);
    await expect(service.countByStatus(OUTBOX_STATUS.PENDING)).resolves.toBe(4);
    await expect(
      new NotificationOutboxService({
        query: vi.fn(async () => []),
      } as unknown as DataSource).countByStatus(OUTBOX_STATUS.PENDING),
    ).resolves.toBe(0);
  });

  it('truncates a reason code to the column width', () => {
    expect(toOutboxReasonCode('X'.repeat(200))).toHaveLength(64);
    expect(toOutboxReasonCode('PUBLISH_FAILED')).toBe('PUBLISH_FAILED');
  });
});
