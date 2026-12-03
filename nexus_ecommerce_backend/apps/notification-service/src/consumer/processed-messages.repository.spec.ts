import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { ProcessedMessagesRepository } from './processed-messages.repository.js';

function fakeDataSource(claimRows: unknown[]): {
  db: DataSource;
  queries: Array<{ sql: string; params: unknown[] }>;
  workSeen: EntityManager[];
} {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const workSeen: EntityManager[] = [];
  const manager = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      return claimRows;
    }),
  } as unknown as EntityManager;
  const db = {
    transaction: vi.fn(async (cb: (m: EntityManager) => Promise<unknown>) => {
      workSeen.push(manager);
      return cb(manager);
    }),
  } as unknown as DataSource;
  return { db, queries, workSeen };
}

describe('ProcessedMessagesRepository.runOnce', () => {
  const meta = { eventType: 'OrderPaid', traceId: 'trace-1' };

  it('claims the message and runs the work in the same transaction', async () => {
    const { db, queries, workSeen } = fakeDataSource([
      { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' },
    ]);
    const repo = new ProcessedMessagesRepository(db);
    const work = vi.fn(async () => 'done');

    const result = await repo.runOnce('msg-1', 'consumer-a', meta, work);

    expect(result).toEqual({ duplicate: false, result: 'done' });
    expect(workSeen).toHaveLength(1);
    expect(work).toHaveBeenCalledWith(workSeen[0]);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toMatch(
      /INSERT INTO processed_messages[\s\S]*ON CONFLICT \(message_id, consumer_name\) DO NOTHING/,
    );
    expect(queries[0].params).toEqual([
      'msg-1',
      'consumer-a',
      'OrderPaid',
      'trace-1',
    ]);
  });

  it('detects a duplicate claim and skips the work', async () => {
    const { db } = fakeDataSource([]);
    const repo = new ProcessedMessagesRepository(db);
    const work = vi.fn(async () => 'never');

    const result = await repo.runOnce('msg-1', 'consumer-a', meta, work);

    expect(result).toEqual({ duplicate: true });
    expect(work).not.toHaveBeenCalled();
  });

  it('stores a null trace_id when the envelope has none', async () => {
    const { db, queries } = fakeDataSource([{ id: 'x' }]);
    const repo = new ProcessedMessagesRepository(db);

    await repo.runOnce(
      'msg-2',
      'consumer-a',
      { eventType: 'OrderPaid' },
      async () => undefined,
    );

    expect(queries[0].params[3]).toBeNull();
  });

  it('propagates work failures so the claim rolls back with the transaction', async () => {
    const { db } = fakeDataSource([{ id: 'x' }]);
    const repo = new ProcessedMessagesRepository(db);
    const failure = new Error('handler exploded');

    await expect(
      repo.runOnce('msg-3', 'consumer-a', meta, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });
});
