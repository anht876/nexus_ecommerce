import { DataSource } from 'typeorm';
import { AUCTION_ENTITIES } from '../entities/index.js';
import { InitAuctionSchema1710000000000 } from './migrations/1710000000000-InitAuctionSchema.js';
import { AddAuctionInvites1710000001000 } from './migrations/1710000001000-AddAuctionInvites.js';
import { AddAuctionEligibilityProjection1710000002000 } from './migrations/1710000002000-AddAuctionEligibilityProjection.js';
import { AddAuctionSettlement1710000003000 } from './migrations/1710000003000-AddAuctionSettlement.js';
import { UniqueActiveAuctionsPerSku1710000006000 } from './migrations/1710000006000-UniqueActiveAuctionsPerSku.js';
import { AddAuctionDeposits1710000007000 } from './migrations/1710000007000-AddAuctionDeposits.js';
import { AddAuctionCode1710000008000 } from './migrations/1710000008000-AddAuctionCode.js';
import { resolveAuctionDatabaseUrl } from './database-url.js';

export const AUCTION_MIGRATIONS = [
  InitAuctionSchema1710000000000,
  AddAuctionInvites1710000001000,
  AddAuctionEligibilityProjection1710000002000,
  AddAuctionSettlement1710000003000,
  UniqueActiveAuctionsPerSku1710000006000,
  AddAuctionDeposits1710000007000,
  AddAuctionCode1710000008000,
];

export function createAuctionDataSource(
  url = resolveAuctionDatabaseUrl(),
): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    entities: AUCTION_ENTITIES,
    migrations: AUCTION_MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
  });
}
