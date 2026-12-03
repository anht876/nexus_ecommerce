export const AUCTION_MANUAL_DB_NAME = 'nexus_manual_auction';
export const AUCTION_TEST_DB_NAME = 'nexus_test_auction';

export function resolveAuctionDatabaseUrl(env = process.env): string {
  const raw = env.AUCTION_DATABASE_URL;
  if (!raw)
    throw new Error(
      'Set AUCTION_DATABASE_URL to a local PostgreSQL URL for nexus_manual_auction.',
    );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('AUCTION_DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw new Error(
      'AUCTION_DATABASE_URL must use postgres:// or postgresql://.',
    );
  return url.toString();
}

export function resolveAuctionTestDatabaseUrl(env = process.env): string {
  const base = new URL(resolveAuctionDatabaseUrl(env));
  base.pathname = `/${AUCTION_TEST_DB_NAME}`;
  return base.toString();
}
