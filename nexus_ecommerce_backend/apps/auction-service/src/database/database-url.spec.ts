import { describe, expect, it } from 'vitest';
import {
  AUCTION_TEST_DB_NAME,
  resolveAuctionDatabaseUrl,
  resolveAuctionTestDatabaseUrl,
} from './database-url.js';

describe('Auction database URL helpers', () => {
  it('requires a configured database URL', () => {
    expect(() => resolveAuctionDatabaseUrl({})).toThrow(
      'Set AUCTION_DATABASE_URL',
    );
  });

  it('validates URL syntax and the PostgreSQL protocol', () => {
    expect(() =>
      resolveAuctionDatabaseUrl({ AUCTION_DATABASE_URL: 'not a url' }),
    ).toThrow('must be a valid PostgreSQL URL');
    expect(() =>
      resolveAuctionDatabaseUrl({ AUCTION_DATABASE_URL: 'mysql://db/auction' }),
    ).toThrow('must use postgres:// or postgresql://');
  });

  it('normalizes a PostgreSQL URL and resolves the dedicated test database', () => {
    const env = {
      AUCTION_DATABASE_URL:
        'postgresql://postgres:secret@localhost:5433/nexus_manual_auction',
    };
    expect(resolveAuctionDatabaseUrl(env)).toBe(
      'postgresql://postgres:secret@localhost:5433/nexus_manual_auction',
    );
    const testUrl = new URL(resolveAuctionTestDatabaseUrl(env));
    expect(testUrl.pathname).toBe(`/${AUCTION_TEST_DB_NAME}`);
  });
});
