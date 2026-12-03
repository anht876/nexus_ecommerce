import { describe, expect, it } from 'vitest';
import { assertLocalDevelopmentOperation } from './runner.js';
import { NOTIFICATION_MANUAL_DB_NAME } from './database-url.js';

const LOCAL_URL = `postgresql://postgres:pw@localhost:5432/${NOTIFICATION_MANUAL_DB_NAME}`;

function input(
  overrides: Partial<
    Parameters<typeof assertLocalDevelopmentOperation>[0]
  > = {},
) {
  return {
    nodeEnv: 'development',
    databaseUrl: LOCAL_URL,
    confirmed: false,
    ...overrides,
  };
}

describe('assertLocalDevelopmentOperation (runner guards)', () => {
  it('allows setup and migrate against the local notification database', () => {
    expect(() =>
      assertLocalDevelopmentOperation(input(), 'setup'),
    ).not.toThrow();
    expect(() =>
      assertLocalDevelopmentOperation(input(), 'migrate'),
    ).not.toThrow();
  });

  it('refuses every command when NODE_ENV=production', () => {
    for (const operation of ['setup', 'migrate', 'rollback'] as const) {
      expect(() =>
        assertLocalDevelopmentOperation(
          input({ nodeEnv: 'production', confirmed: true }),
          operation,
        ),
      ).toThrow(/NODE_ENV=production/);
    }
  });

  it('refuses non-local database hosts', () => {
    expect(() =>
      assertLocalDevelopmentOperation(
        input({
          databaseUrl: `postgresql://postgres:pw@db.prod.internal:5432/${NOTIFICATION_MANUAL_DB_NAME}`,
        }),
        'setup',
      ),
    ).toThrow(/is not local/);
  });

  it('refuses any database other than nexus_manual_notification', () => {
    expect(() =>
      assertLocalDevelopmentOperation(
        input({
          databaseUrl:
            'postgresql://postgres:pw@localhost:5432/nexus_manual_commerce',
        }),
        'migrate',
      ),
    ).toThrow(/is not "nexus_manual_notification"/);
  });

  it('refuses rollback without the confirmation flag and allows it with the flag', () => {
    expect(() => assertLocalDevelopmentOperation(input(), 'rollback')).toThrow(
      /confirmation flag/,
    );
    expect(() =>
      assertLocalDevelopmentOperation(input({ confirmed: true }), 'rollback'),
    ).not.toThrow();
  });

  it('rejects malformed or non-postgres database URLs', () => {
    expect(() =>
      assertLocalDevelopmentOperation(input({ databaseUrl: 'nope' }), 'setup'),
    ).toThrow(/not a valid URL/);
    expect(() =>
      assertLocalDevelopmentOperation(
        input({ databaseUrl: 'mysql://u@localhost:3306/db' }),
        'setup',
      ),
    ).toThrow(/postgres protocol/);
  });
});
