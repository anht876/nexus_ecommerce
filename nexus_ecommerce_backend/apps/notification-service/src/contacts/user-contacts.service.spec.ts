import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager } from 'typeorm';
import { UserContactsService } from './user-contacts.service.js';

const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';

function build() {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const managerRows: Array<{ email: string }> = [];
  const manager = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      if (/SELECT email FROM user_contacts/.test(sql)) return managerRows;
      return [];
    }),
  };
  const db = {
    query: manager.query,
    manager,
  } as unknown as DataSource;
  return { service: new UserContactsService(db), queries, managerRows };
}

describe('UserContactsService.upsert', () => {
  it('uses the transaction manager when provided', async () => {
    const { service, queries } = build();
    const txQueries: Array<{ sql: string; params: unknown[] }> = [];
    const manager = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        txQueries.push({ sql, params });
        return [];
      }),
    } as unknown as EntityManager;

    await service.upsert(USER_ID, 'a@example.com', manager);

    expect(manager.query).toHaveBeenCalledTimes(1);
    expect(txQueries[0].sql).toMatch(/INSERT INTO user_contacts/);
    expect(txQueries[0].sql).toMatch(/ON CONFLICT/);
    expect(txQueries[0].params).toEqual([USER_ID, 'a@example.com']);
    expect(queries).toHaveLength(0);
  });

  it('falls back to the DataSource manager when none is provided', async () => {
    const { service, queries } = build();
    await service.upsert(USER_ID, 'a@example.com');
    expect(queries).toHaveLength(1);
    expect(queries[0].params).toEqual([USER_ID, 'a@example.com']);
  });
});

describe('UserContactsService.findEmailByUserId', () => {
  it('returns the stored email when a contact exists', async () => {
    const { service, managerRows } = build();
    managerRows.push({ email: 'stored@example.com' });
    await expect(service.findEmailByUserId(USER_ID)).resolves.toBe(
      'stored@example.com',
    );
  });

  it('returns null when the user has no contact row', async () => {
    const { service } = build();
    await expect(service.findEmailByUserId(USER_ID)).resolves.toBeNull();
  });
});
