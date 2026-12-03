import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_MANUAL_DB_NAME,
  NOTIFICATION_TEST_DB_NAME,
  resolveNotificationDatabaseUrl,
  resolveNotificationTestDatabaseUrl,
} from './database-url.js';

const EXPLICIT = `postgresql://user:secret@localhost:5432/${NOTIFICATION_MANUAL_DB_NAME}`;
const COMMERCE =
  'postgresql://commerce_user:pw@localhost:5432/nexus_manual_commerce';

describe('resolveNotificationDatabaseUrl', () => {
  it('prefers an explicit NOTIFICATION_DATABASE_URL', () => {
    expect(
      resolveNotificationDatabaseUrl({
        NOTIFICATION_DATABASE_URL: EXPLICIT,
        COMMERCE_DATABASE_URL: COMMERCE,
      }),
    ).toBe(EXPLICIT);
  });

  it('derives from COMMERCE_DATABASE_URL by swapping the database name', () => {
    const resolved = resolveNotificationDatabaseUrl({
      COMMERCE_DATABASE_URL: COMMERCE,
    });
    expect(resolved).toBe(
      `postgresql://commerce_user:pw@localhost:5432/${NOTIFICATION_MANUAL_DB_NAME}`,
    );
  });

  it('fails with a clear error when nothing valid is configured (no invented credentials)', () => {
    expect(() => resolveNotificationDatabaseUrl({})).toThrow(
      /NOTIFICATION_DATABASE_URL/,
    );
    expect(() => resolveNotificationDatabaseUrl({})).toThrow(
      /No default credentials are assumed/,
    );
  });

  it('rejects non-postgres URLs and malformed values', () => {
    expect(() =>
      resolveNotificationDatabaseUrl({
        NOTIFICATION_DATABASE_URL: 'mysql://user@localhost:3306/db',
      }),
    ).toThrow(/NOTIFICATION_DATABASE_URL/);
    expect(() =>
      resolveNotificationDatabaseUrl({
        NOTIFICATION_DATABASE_URL: 'not a url',
        COMMERCE_DATABASE_URL: 'also not a url',
      }),
    ).toThrow(/NOTIFICATION_DATABASE_URL/);
  });
});

describe('resolveNotificationTestDatabaseUrl', () => {
  it('derives the dedicated test database from NOTIFICATION_DATABASE_URL', () => {
    expect(
      resolveNotificationTestDatabaseUrl({
        NOTIFICATION_DATABASE_URL: EXPLICIT,
      }),
    ).toBe(
      `postgresql://user:secret@localhost:5432/${NOTIFICATION_TEST_DB_NAME}`,
    );
  });

  it('derives the dedicated test database from COMMERCE_DATABASE_URL', () => {
    expect(
      resolveNotificationTestDatabaseUrl({ COMMERCE_DATABASE_URL: COMMERCE }),
    ).toBe(
      `postgresql://commerce_user:pw@localhost:5432/${NOTIFICATION_TEST_DB_NAME}`,
    );
  });

  it('never points at the manual database and fails clearly when unconfigured', () => {
    expect(() => resolveNotificationTestDatabaseUrl({})).toThrow(
      /NOTIFICATION_DATABASE_URL/,
    );
    const resolved = resolveNotificationTestDatabaseUrl({
      NOTIFICATION_DATABASE_URL: EXPLICIT,
    });
    expect(resolved).not.toContain(NOTIFICATION_MANUAL_DB_NAME);
  });
});
