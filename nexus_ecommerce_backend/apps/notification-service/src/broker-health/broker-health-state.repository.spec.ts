import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { BrokerHealthStateRepository } from './broker-health-state.repository.js';

const BROKER = 'rabbitmq';
const SERVICE = 'notification-service';

function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    broker_id: BROKER,
    service_id: SERVICE,
    state: 'AVAILABLE',
    outage_id: null,
    unavailable_event_id: null,
    recovered_event_id: null,
    detected_at: null,
    consecutive_failures: 0,
    last_reason: null,
    last_check_at: null,
    ...overrides,
  };
}

/**
 * Fake that answers by matching the SQL text, so the assertions are about the
 * repository's contract (locking, idempotency, what it returns) and not about a
 * canned call sequence.
 */
function buildManager(rowsByQuery: Array<{ match: string; rows: unknown[] }>) {
  const executed: Array<{ sql: string; params: unknown[] }> = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    executed.push({ sql, params });
    for (const entry of rowsByQuery) {
      if (sql.includes(entry.match)) return entry.rows;
    }
    return [];
  });
  const manager = { query } as unknown as EntityManager;
  return { manager, query, executed };
}

function buildRepository(
  rowsByQuery: Array<{ match: string; rows: unknown[] }>,
) {
  const { manager, executed } = buildManager(rowsByQuery);
  const db = {
    query: manager.query,
  } as unknown as DataSource;
  return {
    repository: new BrokerHealthStateRepository(db),
    manager,
    executed,
  };
}

const OUTAGE_PARAMS = {
  brokerId: BROKER,
  serviceId: SERVICE,
  outageId: '11111111-1111-4111-8111-111111111111',
  unavailableEventId: '22222222-2222-4222-8222-222222222222',
  recoveredEventId: '33333333-3333-4333-8333-333333333333',
  detectedAt: new Date('2026-11-07T08:00:00.000Z'),
  reason: 'ECONNREFUSED',
  consecutiveFailures: 3,
};

describe('BrokerHealthStateRepository', () => {
  it('reads and maps the persisted row', async () => {
    const { repository } = buildRepository([
      {
        match: 'FROM broker_health_state',
        rows: [
          dbRow({
            state: 'UNAVAILABLE',
            outage_id: OUTAGE_PARAMS.outageId,
            unavailable_event_id: OUTAGE_PARAMS.unavailableEventId,
            recovered_event_id: OUTAGE_PARAMS.recoveredEventId,
            detected_at: OUTAGE_PARAMS.detectedAt,
            consecutive_failures: 3,
            last_reason: 'ECONNREFUSED',
          }),
        ],
      },
    ]);

    const state = await repository.read(BROKER);
    expect(state?.state).toBe('UNAVAILABLE');
    expect(state?.unavailableEventId).toBe(OUTAGE_PARAMS.unavailableEventId);
    expect(state?.detectedAt).toEqual(OUTAGE_PARAMS.detectedAt);
  });

  it('returns null when no state was persisted yet', async () => {
    const { repository } = buildRepository([]);
    await expect(repository.read(BROKER)).resolves.toBeNull();
  });

  it('opens an outage with the generated identity and locks the row', async () => {
    const { repository, manager, executed } = buildRepository([
      { match: 'FOR UPDATE', rows: [] },
      {
        match: 'INSERT INTO broker_health_state',
        rows: [
          dbRow({
            state: 'UNAVAILABLE',
            outage_id: OUTAGE_PARAMS.outageId,
            unavailable_event_id: OUTAGE_PARAMS.unavailableEventId,
            recovered_event_id: OUTAGE_PARAMS.recoveredEventId,
            detected_at: OUTAGE_PARAMS.detectedAt,
            consecutive_failures: OUTAGE_PARAMS.consecutiveFailures,
            last_reason: OUTAGE_PARAMS.reason,
          }),
        ],
      },
    ]);

    const result = await repository.openOutage(OUTAGE_PARAMS, manager);

    expect(result.opened).toBe(true);
    // The caller enqueues the event with the persisted identity.
    expect(result.state.unavailableEventId).toBe(
      OUTAGE_PARAMS.unavailableEventId,
    );
    // The lock is what makes the state change and the outbox enqueue atomic.
    expect(executed[0].sql).toContain('FOR UPDATE');
    const insert = executed.find((entry) =>
      entry.sql.includes('INSERT INTO broker_health_state'),
    );
    expect(insert?.sql).toContain(`'UNAVAILABLE'`);
    // One statement: the row comes back through RETURNING.
    expect(insert?.sql).toContain('RETURNING');
    expect(insert?.params).toEqual([
      BROKER,
      SERVICE,
      OUTAGE_PARAMS.outageId,
      OUTAGE_PARAMS.unavailableEventId,
      OUTAGE_PARAMS.recoveredEventId,
      OUTAGE_PARAMS.detectedAt,
      OUTAGE_PARAMS.consecutiveFailures,
      OUTAGE_PARAMS.reason,
    ]);
  });

  it('keeps the EXISTING outage identity when one is already persisted (restart safety)', async () => {
    const existing = dbRow({
      state: 'UNAVAILABLE',
      outage_id: '99999999-9999-4999-8999-999999999999',
      unavailable_event_id: '88888888-8888-4888-8888-888888888888',
      recovered_event_id: '77777777-7777-4777-8777-777777777777',
      detected_at: new Date('2026-11-07T07:00:00.000Z'),
    });
    const { repository, manager, executed } = buildRepository([
      { match: 'FOR UPDATE', rows: [existing] },
    ]);

    const result = await repository.openOutage(OUTAGE_PARAMS, manager);

    expect(result.opened).toBe(false);
    // The caller must enqueue with the PERSISTED ids, so the unique constraint
    // on notification_outbox.event_id blocks a duplicate event.
    expect(result.state.unavailableEventId).toBe(
      '88888888-8888-4888-8888-888888888888',
    );
    expect(result.state.outageId).toBe('99999999-9999-4999-8999-999999999999');
    // No new outage row was written.
    expect(
      executed.some(
        (entry) =>
          entry.sql.includes(`state = 'UNAVAILABLE'`) &&
          entry.sql.includes('INSERT'),
      ),
    ).toBe(false);
  });

  it('closes an outage and returns the previous state carrying the recovery eventId', async () => {
    const previous = dbRow({
      state: 'UNAVAILABLE',
      outage_id: OUTAGE_PARAMS.outageId,
      unavailable_event_id: OUTAGE_PARAMS.unavailableEventId,
      recovered_event_id: OUTAGE_PARAMS.recoveredEventId,
      detected_at: OUTAGE_PARAMS.detectedAt,
    });
    const { repository, manager, executed } = buildRepository([
      { match: 'FOR UPDATE', rows: [previous] },
    ]);

    const result = await repository.closeOutage(BROKER, SERVICE, manager);

    expect(result.closed).toBe(true);
    expect(result.state?.recoveredEventId).toBe(OUTAGE_PARAMS.recoveredEventId);
    const update = executed.find((entry) =>
      entry.sql.includes('UPDATE broker_health_state'),
    );
    expect(update?.sql).toContain(`state = 'AVAILABLE'`);
    expect(update?.sql).toContain('outage_id = NULL');
    expect(update?.sql).toContain('recovered_event_id = NULL');
  });

  it('reports closed=false when no outage is open, so a recovery cannot be recorded twice', async () => {
    const { repository, manager } = buildRepository([
      { match: 'FOR UPDATE', rows: [dbRow()] },
    ]);
    const result = await repository.closeOutage(BROKER, SERVICE, manager);
    expect(result.closed).toBe(false);
  });

  it('reports closed=false when nothing was persisted at all', async () => {
    const { repository, manager } = buildRepository([]);
    const result = await repository.closeOutage(BROKER, SERVICE, manager);
    expect(result.closed).toBe(false);
  });

  it('upserts check bookkeeping without touching the outage identity', async () => {
    const { repository, executed } = buildRepository([]);

    await repository.recordCheck({
      brokerId: BROKER,
      serviceId: SERVICE,
      ok: false,
      reason: 'CHECK_TIMEOUT',
      consecutiveFailures: 2,
    });

    const upsert = executed[0];
    expect(upsert.sql).toContain('ON CONFLICT (broker_id) DO UPDATE');
    // The DO UPDATE branch must not touch state/outage columns, otherwise the
    // consistency CHECK could be violated for an ongoing outage.
    const updatePart = upsert.sql.split('DO UPDATE SET')[1];
    expect(updatePart).not.toContain('state');
    expect(updatePart).not.toContain('outage_id');
    expect(updatePart).toContain('last_reason');
    expect(upsert.params).toEqual([BROKER, SERVICE, 2, 'CHECK_TIMEOUT']);
  });

  it('stores no reason for a successful check', async () => {
    const { repository, executed } = buildRepository([]);
    await repository.recordCheck({
      brokerId: BROKER,
      serviceId: SERVICE,
      ok: true,
      reason: 'IGNORED',
      consecutiveFailures: 0,
    });
    expect(executed[0].params[3]).toBeNull();
  });
});
