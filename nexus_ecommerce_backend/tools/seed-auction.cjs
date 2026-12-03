#!/usr/bin/env node
const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const connectionString = process.env.AUCTION_DATABASE_URL;
const isConfirmedDeploySeed =
  process.env.DEMO_SEED_ORCHESTRATOR === '1' &&
  process.env.DEMO_SEED_CONFIRM === 'I_UNDERSTAND_DEMO_DATA';
const depositRate = Number(process.env.AUCTION_DEPOSIT_RATE);
const depositMin = Number(process.env.AUCTION_DEPOSIT_MIN_AMOUNT);
const depositMax = Number(process.env.AUCTION_DEPOSIT_MAX_AMOUNT);

if (!connectionString) {
  throw new Error('Set AUCTION_DATABASE_URL before seeding.');
}
if (
  !Number.isFinite(depositRate) ||
  depositRate < 0 ||
  !Number.isFinite(depositMin) ||
  depositMin <= 0 ||
  !Number.isFinite(depositMax) ||
  depositMax < depositMin
) {
  throw new Error(
    'Set valid AUCTION_DEPOSIT_RATE and AUCTION_DEPOSIT_* values before seeding.',
  );
}
if (process.env.NODE_ENV === 'production' && !isConfirmedDeploySeed) {
  throw new Error(
    'auction:seed refused in production without DEMO_SEED_CONFIRM and orchestrator.',
  );
}

const pool = new Pool({
  connectionString,
  connectionTimeoutMillis: 7000,
  max: 2,
});

let DEMO_SELLER;
let DEMO_BUYER_1;
let DEMO_BUYER_2;

const AUCTIONS = [
  {
    id: 'a1000000-0000-4000-8000-000000000001',
    auctionCode: 'DEMO-AUCTION-001',
    productId: '20000000-0000-4000-8000-000000000001',
    sellerId: DEMO_SELLER,
    startingPrice: '10000000.00',
    bidIncrement: '500000.00',
    startAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    endAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
    status: 'SCHEDULED',
    visibility: 'PUBLIC',
    currentHighestBid: null,
    highestBidderId: null,
    version: 1,
    extensionCount: 0,
    winnerId: null,
    finalPrice: null,
    settledAt: null,
  },
  {
    id: 'a1000000-0000-4000-8000-000000000002',
    auctionCode: 'DEMO-AUCTION-002',
    productId: '20000000-0000-4000-8000-000000000002',
    sellerId: DEMO_SELLER,
    startingPrice: '12000000.00',
    bidIncrement: '500000.00',
    startAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    endAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    status: 'ACTIVE',
    visibility: 'PUBLIC',
    currentHighestBid: '14500000.00',
    highestBidderId: DEMO_BUYER_2,
    version: 4,
    extensionCount: 0,
    winnerId: null,
    finalPrice: null,
    settledAt: null,
  },
  {
    id: 'a1000000-0000-4000-8000-000000000003',
    auctionCode: 'DEMO-AUCTION-003',
    productId: '20000000-0000-4000-8000-000000000003',
    sellerId: DEMO_SELLER,
    startingPrice: '40000000.00',
    bidIncrement: '1000000.00',
    startAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
    endAt: new Date(Date.now() - 1 * 3600 * 1000).toISOString(),
    status: 'ENDED',
    visibility: 'PUBLIC',
    currentHighestBid: '45000000.00',
    highestBidderId: DEMO_BUYER_1,
    version: 5,
    extensionCount: 1,
    winnerId: DEMO_BUYER_1,
    finalPrice: '45000000.00',
    settledAt: null,
  },
];

const BIDS = [
  {
    id: 'b1000000-0000-4000-8000-000000000001',
    auctionId: 'a1000000-0000-4000-8000-000000000002',
    bidderId: DEMO_BUYER_1,
    amount: '12500000.00',
    placedAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
    idempotencyKey: 'idemp-bid-001',
  },
  {
    id: 'b1000000-0000-4000-8000-000000000002',
    auctionId: 'a1000000-0000-4000-8000-000000000002',
    bidderId: DEMO_BUYER_2,
    amount: '13000000.00',
    placedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    idempotencyKey: 'idemp-bid-002',
  },
  {
    id: 'b1000000-0000-4000-8000-000000000003',
    auctionId: 'a1000000-0000-4000-8000-000000000002',
    bidderId: DEMO_BUYER_1,
    amount: '14000000.00',
    placedAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    idempotencyKey: 'idemp-bid-003',
  },
  {
    id: 'b1000000-0000-4000-8000-000000000004',
    auctionId: 'a1000000-0000-4000-8000-000000000002',
    bidderId: DEMO_BUYER_2,
    amount: '14500000.00',
    placedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    idempotencyKey: 'idemp-bid-004',
  },
];

async function resolveDemoUsers(client) {
  const identityUrl = process.env.IDENTITY_DATABASE_URL;
  if (!identityUrl)
    throw new Error('Set IDENTITY_DATABASE_URL before auction:seed.');
  const identityPool = new Pool({
    connectionString: identityUrl,
    connectionTimeoutMillis: 7000,
    max: 1,
  });
  try {
    const result = await identityPool.query(
      `SELECT normalized_email, id FROM users
       WHERE normalized_email IN ($1, $2, $3) AND deleted_at IS NULL`,
      [
        'demo.seller01@nexus.local',
        'demo.buyer01@nexus.local',
        'demo.buyer02@nexus.local',
      ],
    );
    const users = new Map(
      result.rows.map((row) => [row.normalized_email, row.id]),
    );
    DEMO_SELLER = users.get('demo.seller01@nexus.local');
    DEMO_BUYER_1 = users.get('demo.buyer01@nexus.local');
    DEMO_BUYER_2 = users.get('demo.buyer02@nexus.local');
    if (!DEMO_SELLER || !DEMO_BUYER_1 || !DEMO_BUYER_2) {
      throw new Error(
        'Required demo auction users are missing. Run identity:seed:demo first.',
      );
    }
  } finally {
    await identityPool.end();
  }
}

async function resolveDemoProducts() {
  const catalogUrl = process.env.CATALOG_DATABASE_URL;
  if (!catalogUrl)
    throw new Error('Set CATALOG_DATABASE_URL before auction:seed.');
  const catalogPool = new Pool({
    connectionString: catalogUrl,
    connectionTimeoutMillis: 7000,
    max: 1,
  });
  try {
    const result = await catalogPool.query(
      `SELECT id, name FROM catalog.products
       WHERE name IN ($1, $2, $3) AND is_deleted = FALSE
       ORDER BY name`,
      [
        'iPhone 15 Pro Max 512GB',
        'iPhone 15 128GB',
        'Samsung Galaxy S24 Ultra 512GB',
      ],
    );
    const products = new Map(result.rows.map((row) => [row.name, row.id]));
    const ids = [
      products.get('iPhone 15 Pro Max 512GB'),
      products.get('iPhone 15 128GB'),
      products.get('Samsung Galaxy S24 Ultra 512GB'),
    ];
    if (ids.some((id) => !id)) {
      throw new Error(
        'Required demo auction products are missing. Run catalog:seed:demo first.',
      );
    }
    AUCTIONS.forEach((auction, index) => {
      auction.productId = ids[index];
    });
  } finally {
    await catalogPool.end();
  }
}

async function main() {
  const client = await pool.connect();
  await resolveDemoUsers(client);
  await resolveDemoProducts();
  AUCTIONS.forEach((auction) => {
    auction.sellerId = DEMO_SELLER;
  });
  BIDS.forEach((bid) => {
    bid.bidderId =
      bid.id.endsWith('2') || bid.id.endsWith('4')
        ? DEMO_BUYER_2
        : DEMO_BUYER_1;
  });
  try {
    console.log(
      '[auction:seed] Seeding demo auctions, bids, and audit records...',
    );
    await client.query('BEGIN');

    // Insert Auctions
    for (const a of AUCTIONS) {
      const rawDeposit = Number(a.startingPrice) * depositRate;
      const depositAmount = Math.round(
        Math.max(Math.min(rawDeposit, depositMax), depositMin),
      );
      if (!Number.isSafeInteger(depositAmount) || depositAmount <= 0) {
        throw new Error(`Invalid deposit amount for ${a.auctionCode}.`);
      }
      await client.query(
        `INSERT INTO auctions(id, auction_code, product_id, seller_id, starting_price, bid_increment, start_at, end_at, status, visibility, current_highest_bid, highest_bidder_id, version, extension_count, winner_id, final_price, settled_at, deposit_rate, deposit_amount)
         VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           current_highest_bid = EXCLUDED.current_highest_bid,
           highest_bidder_id = EXCLUDED.highest_bidder_id,
           winner_id = EXCLUDED.winner_id,
           final_price = EXCLUDED.final_price,
           deposit_rate = EXCLUDED.deposit_rate,
           deposit_amount = EXCLUDED.deposit_amount,
           updated_at = NOW()`,
        [
          a.id,
          a.auctionCode,
          a.productId,
          a.sellerId,
          a.startingPrice,
          a.bidIncrement,
          a.startAt,
          a.endAt,
          a.status,
          a.visibility,
          a.currentHighestBid,
          a.highestBidderId,
          a.version,
          a.extensionCount,
          a.winnerId,
          a.finalPrice,
          a.settledAt,
          depositRate.toString(),
          depositAmount.toString(),
        ],
      );
    }

    // Insert Bids
    for (const b of BIDS) {
      await client.query(
        `INSERT INTO bids(id, auction_id, bidder_id, amount, placed_at, idempotency_key)
         VALUES($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [b.id, b.auctionId, b.bidderId, b.amount, b.placedAt, b.idempotencyKey],
      );
    }

    // Insert sample Auction Audit entry
    await client.query(
      `INSERT INTO auction_audit(id, auction_id, actor_id, action, details)
       VALUES($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        'd1000000-0000-4000-8000-000000000001',
        'a1000000-0000-4000-8000-000000000002',
        DEMO_BUYER_2,
        'BID_PLACED',
        JSON.stringify({
          amount: '14500000.00',
          bidId: 'b1000000-0000-4000-8000-000000000004',
        }),
      ],
    );

    await client.query('COMMIT');
    console.log(
      '[auction:seed] SUCCESS: Seeded 3 auctions, 4 bids, and 1 audit entry.',
    );
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[auction:seed] FAILED:', err.message || err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[auction:seed] Unexpected error:', err);
  process.exit(1);
});
