#!/usr/bin/env node
'use strict';

/**
 * Project Nexus — Identity demo seed (v3).
 *
 * Run AFTER:
 *   npm run identity:setup
 * or:
 *   node tools/setup-identity.cjs
 *
 * This script creates repeatable fictional demo fixtures. UUIDs are generated
 * with crypto.randomUUID() at runtime; existing demo users are
 * resolved by normalized email so reruns retain their persisted IDs.
 * Re-running it resets selected demo-account fixtures (roles,
 * seller-upgrade requests, demo addresses, and seeded reputation fixtures) so
 * the scenarios return to a known state. It does not drop tables or databases.
 *
 * It deliberately does not seed Notification preferences, Watchlists, products,
 * carts, orders/payments/shipments, auction/bids, or reputation badges because
 * those belong to other services or have no approved authoritative schema/rules.
 * Production execution is allowed only through the explicitly confirmed deploy
 * demo orchestrator; ordinary service startup never invokes this script.
 */
const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const isConfirmedDeploySeed =
  process.env.DEMO_SEED_ORCHESTRATOR === '1' &&
  process.env.DEMO_SEED_CONFIRM === 'I_UNDERSTAND_DEMO_DATA';
if (
  (process.env.NODE_ENV || '').toLowerCase() === 'production' &&
  !isConfirmedDeploySeed
) {
  throw new Error(
    'Refusing demo seed in production without DEMO_SEED_CONFIRM and orchestrator.',
  );
}

const databaseUrl = process.env.IDENTITY_DATABASE_URL;
const unresolved = (value) =>
  !value || /YOUR_[A-Z0-9_]*PASSWORD|REPLACE_WITH|GENERATE_/i.test(value);
if (unresolved(databaseUrl)) {
  throw new Error(
    'Set a real IDENTITY_DATABASE_URL in the root .env before running the Identity demo seed.',
  );
}
if (unresolved(process.env.DATA_ENCRYPTION_KEY)) {
  throw new Error(
    'Set DATA_ENCRYPTION_KEY to a real Base64-encoded 32-byte key before running the Identity demo seed.',
  );
}
let databaseName = '';
try {
  const parsedUrl = new URL(databaseUrl);
  databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
  if (!databaseName) throw new Error('Missing database name.');
} catch {
  throw new Error(
    'IDENTITY_DATABASE_URL must be a valid PostgreSQL connection URL including the database name.',
  );
}

const key = Buffer.from(process.env.DATA_ENCRYPTION_KEY || '', 'base64');
if (key.length !== 32) {
  throw new Error(
    'DATA_ENCRYPTION_KEY must be a Base64-encoded 32-byte key in the root .env.',
  );
}
const configuredDemoPassword = process.env.SEED_DEMO_PASSWORD;
if (configuredDemoPassword && unresolved(configuredDemoPassword)) {
  throw new Error(
    'Replace SEED_DEMO_PASSWORD with a strong local demo password before running the Identity demo seed.',
  );
}
const demoPassword = configuredDemoPassword || 'NexusUser123';
const pool = new Pool({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 7000,
  max: 2,
});

const USERS = [
  {
    id: crypto.randomUUID(),
    roles: ['BUYER'],
    status: 'ACTIVE',
    email: 'demo.buyer01@nexus.local',
    phone: '0919000001',
    fullName: 'Demo Buyer One',
    identityNumber: '079099910001',
    gender: 'MALE',
    address: 'Demo profile address 1, District 1, Ho Chi Minh City',
    dateOfBirth: '1998-02-12',
    scenario:
      'Clean buyer: submit seller request, add/edit/delete address, create rating on ORDER-DEMO-004',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER'],
    status: 'ACTIVE',
    email: 'demo.buyer02@nexus.local',
    phone: '0919000002',
    fullName: 'Demo Buyer Two',
    identityNumber: '079099910002',
    gender: 'FEMALE',
    address: 'Demo profile address 2, Thu Duc City, Ho Chi Minh City',
    dateOfBirth: '1999-03-15',
    scenario:
      'Buyer with a PENDING seller-upgrade request and active AUCTION.BID restriction',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER', 'SELLER'],
    status: 'ACTIVE',
    email: 'demo.seller01@nexus.local',
    phone: '0919000003',
    fullName: 'Demo Seller One',
    identityNumber: '079099910003',
    gender: 'MALE',
    address: 'Demo profile address 3, Binh Thanh District, Ho Chi Minh City',
    dateOfBirth: '1995-07-21',
    scenario:
      'Approved seller: has BUYER + SELLER roles; test switching both modes',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER', 'SELLER'],
    status: 'ACTIVE',
    email: 'demo.seller02@nexus.local',
    phone: '0919000004',
    fullName: 'Demo Seller Two',
    identityNumber: '079099910004',
    gender: 'FEMALE',
    address: 'Demo profile address 4, Go Vap District, Ho Chi Minh City',
    dateOfBirth: '1997-11-03',
    scenario:
      'Dual-mode Seller profile seeded for local testing; has an active AUCTION.CREATE penalty and expired/revoked examples; no seller-upgrade request fixture',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER'],
    status: 'ACTIVE',
    email: 'demo.buyer03@nexus.local',
    phone: '0919000005',
    fullName: 'Demo Buyer Three',
    identityNumber: '079099910005',
    gender: 'UNSPECIFIED',
    address: 'Demo profile address 5, Tan Binh District, Ho Chi Minh City',
    dateOfBirth: '2000-04-18',
    scenario:
      'Buyer with a REJECTED seller-upgrade request; can submit a new request',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER'],
    status: 'ACTIVE',
    email: 'demo.buyer04@nexus.local',
    phone: '0919000006',
    fullName: 'Demo Buyer Four',
    identityNumber: '079099910006',
    gender: 'FEMALE',
    address: 'Demo profile address 6, Tan Phu District, Ho Chi Minh City',
    dateOfBirth: '2001-08-22',
    scenario: 'Buyer with a CANCELLED seller-upgrade request; can apply again',
  },
  {
    id: crypto.randomUUID(),
    roles: ['SUPPORT_STAFF'],
    status: 'ACTIVE',
    email: 'demo.support01@nexus.local',
    phone: '0919000007',
    fullName: 'Demo Support Staff',
    identityNumber: '079099910007',
    gender: 'UNSPECIFIED',
    address: 'Nexus Demo Support Office',
    dateOfBirth: '1994-06-09',
    scenario:
      'Support Staff actor: review seller-upgrade requests using SELLER_APPLICATION.REVIEW',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER'],
    status: 'SUSPENDED',
    email: 'demo.suspended01@nexus.local',
    phone: '0919000008',
    fullName: 'Demo Suspended Buyer',
    identityNumber: '079099910008',
    gender: 'OTHER',
    address: 'Nexus Demo Suspended Address',
    dateOfBirth: '1996-01-30',
    scenario:
      'Negative security tests: suspended account must not log in/use protected APIs',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER'],
    status: 'ACTIVE',
    email: 'demo.buyer05@nexus.local',
    phone: '0919000009',
    fullName: 'Demo Buyer Five',
    identityNumber: '079099910009',
    gender: 'UNSPECIFIED',
    address: 'Nexus Demo Buyer Five',
    dateOfBirth: '2002-02-14',
    scenario:
      'Fresh buyer with no address entries or ratings for empty-state tests',
  },
  {
    id: crypto.randomUUID(),
    roles: ['BUYER', 'SELLER'],
    status: 'ACTIVE',
    email: 'demo.seller03@nexus.local',
    phone: '0919000010',
    fullName: 'Demo Seller Three',
    identityNumber: '079099910010',
    gender: 'MALE',
    address: 'Demo profile address 10, District 3, Ho Chi Minh City',
    dateOfBirth: '1996-09-17',
    scenario: 'Third dual-mode Seller account for list/search/role scenarios',
  },
  {
    id: crypto.randomUUID(),
    roles: ['SUPPORT_STAFF'],
    status: 'ACTIVE',
    email: 'demo.support02@nexus.local',
    phone: '0919000011',
    fullName: 'Demo Support Staff Two',
    identityNumber: '079099910011',
    gender: 'FEMALE',
    address: 'Nexus Demo Support Office Two',
    dateOfBirth: '1993-12-10',
    scenario: 'Second Support Staff account for role and authorization tests',
  },
  {
    id: crypto.randomUUID(),
    roles: ['SUPPORT_STAFF'],
    status: 'ACTIVE',
    email: 'demo.support03@nexus.local',
    phone: '0919000012',
    fullName: 'Demo Support Staff Three',
    identityNumber: '079099910012',
    gender: 'OTHER',
    address: 'Nexus Demo Support Office Three',
    dateOfBirth: '1992-05-08',
    scenario:
      'Third Support Staff account for search/pagination and access-control tests',
  },
];

// Every fixture identifier is generated at runtime. Existing demo users are
// matched by normalized email; their already-persisted IDs are reused.
const randomIds = (count) =>
  Array.from({ length: count }, () => crypto.randomUUID());
const IDS = {
  families: randomIds(4),
  audits: randomIds(4),
  outbox: randomIds(4),
  sellerRequests: randomIds(4),
};
const USER_ID = {};
const seenUserEmails = new Set();
for (const user of USERS) {
  const normalizedEmail = user.email.toLowerCase();
  if (seenUserEmails.has(normalizedEmail)) {
    throw new Error(`Duplicate demo user email: ${user.email}`);
  }
  seenUserEmails.add(normalizedEmail);
}
for (const roleCode of ['BUYER', 'SELLER', 'SUPPORT_STAFF']) {
  const count = USERS.filter((user) => user.roles.includes(roleCode)).length;
  if (count < 3 || count > 20) {
    throw new Error(
      `Expected at least 3 representative demo users for role ${roleCode}; found ${count}`,
    );
  }
}

function encryptIdentity(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final(),
  ]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${ciphertext.toString('base64')}`;
}

function hashIdentity(value) {
  return crypto
    .createHmac('sha256', key)
    .update(String(value).trim().toUpperCase())
    .digest('hex');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function getRequiredRoleId(client, roleCode) {
  const result = await client.query(
    'SELECT id FROM roles WHERE code=$1 AND is_deleted=FALSE LIMIT 1',
    [roleCode],
  );
  if (!result.rows[0]) {
    throw new Error(
      `Required role "${roleCode}" is missing. Run node tools/setup-identity.cjs first.`,
    );
  }
  return result.rows[0].id;
}

async function upsertDemoUsers(client, adminId) {
  const passwordHash = await bcrypt.hash(demoPassword, 12);

  for (const [index, user] of USERS.entries()) {
    const savedUser = await client.query(
      `INSERT INTO users (
         id,email,normalized_email,phone,full_name,identity_number_ciphertext,
         identity_number_hash,gender,address,date_of_birth,password_hash,status,
         failed_login_attempts,locked_until,created_at,updated_at,deleted_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,NULL,NOW(),NOW(),NULL)
       ON CONFLICT (normalized_email) DO UPDATE SET
         email=EXCLUDED.email,
         phone=EXCLUDED.phone,
         full_name=EXCLUDED.full_name,
         identity_number_ciphertext=EXCLUDED.identity_number_ciphertext,
         identity_number_hash=EXCLUDED.identity_number_hash,
         gender=EXCLUDED.gender,
         address=EXCLUDED.address,
         date_of_birth=EXCLUDED.date_of_birth,
         password_hash=EXCLUDED.password_hash,
         status=EXCLUDED.status,
         failed_login_attempts=0,
         locked_until=NULL,
         updated_at=NOW(),
         deleted_at=NULL
       RETURNING id`,
      [
        user.id,
        user.email,
        user.email.toLowerCase(),
        user.phone,
        user.fullName,
        encryptIdentity(user.identityNumber),
        hashIdentity(user.identityNumber),
        user.gender,
        user.address,
        user.dateOfBirth,
        passwordHash,
        user.status,
      ],
    );
    if (!savedUser.rows[0]?.id)
      throw new Error(`Failed to upsert demo user ${user.email}.`);
    user.id = savedUser.rows[0].id;
    USER_ID[`U${index + 1}`] = user.id;

    // Normalize only these demo accounts to the role state represented by this seed.
    // We retain custom roles but remove legacy USER/BUYER/SELLER/Support mappings first.
    await client.query(
      `DELETE FROM user_roles
       WHERE user_id=$1
         AND role_id IN (SELECT id FROM roles WHERE code IN ('USER','BUYER','SELLER','SUPPORT_STAFF'))`,
      [user.id],
    );

    for (const roleCode of user.roles) {
      const roleId = await getRequiredRoleId(client, roleCode);
      await client.query(
        `INSERT INTO user_roles(user_id,role_id,assigned_by,assigned_at)
         VALUES($1,$2,$3,NOW())
         ON CONFLICT(user_id,role_id) DO NOTHING`,
        [user.id, roleId, adminId],
      );
    }
  }
}

async function seedSellerUpgradeRequests(client, adminId) {
  const demoUserIds = USERS.map((user) => user.id);

  // Deterministic reset for these fictional demo identities only; preserve other users' requests.
  await client.query(
    'DELETE FROM seller_upgrade_requests WHERE user_id=ANY($1::uuid[])',
    [demoUserIds],
  );

  const requests = [
    {
      id: IDS.sellerRequests[0],
      userId: USER_ID.U3,
      shopName: 'Demo Seller One Store',
      description:
        'Approved demo shop for exercising Seller APIs and account-mode switching.',
      status: 'APPROVED',
      submittedDaysAgo: 9,
      reviewedDaysAgo: 8,
      reviewedBy: adminId,
      reason:
        'Approved for local demo; sample storefront details are complete.',
    },
    {
      id: IDS.sellerRequests[1],
      userId: USER_ID.U2,
      shopName: 'Buyer Two Pending Store',
      description:
        'Pending application used to test admin/staff review and duplicate-pending validation.',
      status: 'PENDING',
      submittedDaysAgo: 1,
      reviewedDaysAgo: null,
      reviewedBy: null,
      reason: null,
    },
    {
      id: IDS.sellerRequests[2],
      userId: USER_ID.U5,
      shopName: 'Buyer Three Rejected Store',
      description:
        'Rejected application for retry and rejection-reason display tests.',
      status: 'REJECTED',
      submittedDaysAgo: 5,
      reviewedDaysAgo: 4,
      reviewedBy: adminId,
      reason: 'Demo rejection: please provide more complete shop information.',
    },
    {
      id: IDS.sellerRequests[3],
      userId: USER_ID.U6,
      shopName: 'Buyer Four Cancelled Store',
      description: 'Cancelled application for cancellation history tests.',
      status: 'CANCELLED',
      submittedDaysAgo: 3,
      reviewedDaysAgo: null,
      reviewedBy: null,
      reason: 'Cancelled by applicant in the demo scenario.',
    },
  ];

  for (const request of requests) {
    await client.query(
      `INSERT INTO seller_upgrade_requests(
         id,user_id,shop_name,shop_description,status,submitted_at,reviewed_at,
         reviewed_by,decision_reason,created_at,updated_at
       ) VALUES(
         $1,$2,$3,$4,$5,
         NOW()-make_interval(days => $6::int),
         CASE WHEN $7::int IS NULL THEN NULL ELSE NOW()-make_interval(days => $7::int) END,
         $8,$9,
         NOW()-make_interval(days => $6::int),
         NOW()
       )`,
      [
        request.id,
        request.userId,
        request.shopName,
        request.description,
        request.status,
        request.submittedDaysAgo,
        request.reviewedDaysAgo,
        request.reviewedBy,
        request.reason,
      ],
    );
  }
}

async function seedAddresses(client) {
  const demoUserIds = USERS.map((user) => user.id);

  // Remove only the four address rows owned by this seed (including legacy fixed-ID rows).
  // User-created addresses and their default flags are intentionally preserved.
  await client.query(
    `DELETE FROM user_addresses
     WHERE user_id=ANY($1::uuid[])
       AND address_line1=ANY($2::varchar[])`,
    [
      demoUserIds,
      [
        '12 Nguyen Hue',
        '45 Le Loi',
        '10 Dien Bien Phu',
        '25 Xo Viet Nghe Tinh',
      ],
    ],
  );

  const addresses = [
    [
      crypto.randomUUID(),
      USER_ID.U1,
      'Home',
      'Demo Buyer One',
      '0919000001',
      '12 Nguyen Hue',
      'Floor 3',
      'Ben Nghe',
      'District 1',
      'Ho Chi Minh City',
      '700000',
      'VN',
      true,
      10,
    ],
    [
      crypto.randomUUID(),
      USER_ID.U1,
      'Office',
      'Demo Buyer One',
      '0919000001',
      '45 Le Loi',
      null,
      'Ben Thanh',
      'District 1',
      'Ho Chi Minh City',
      '700000',
      'VN',
      false,
      6,
    ],
    [
      crypto.randomUUID(),
      USER_ID.U3,
      'Home',
      'Demo Seller One',
      '0919000003',
      '10 Dien Bien Phu',
      null,
      'Ward 15',
      'Binh Thanh District',
      'Ho Chi Minh City',
      '700000',
      'VN',
      true,
      15,
    ],
    [
      crypto.randomUUID(),
      USER_ID.U3,
      'Pickup',
      'Demo Seller One',
      '0919000003',
      '25 Xo Viet Nghe Tinh',
      'Demo pickup location',
      'Ward 21',
      'Binh Thanh District',
      'Ho Chi Minh City',
      '700000',
      'VN',
      false,
      11,
    ],
  ];

  for (const row of addresses) {
    const [
      id,
      userId,
      label,
      recipientName,
      phone,
      addressLine1,
      addressLine2,
      ward,
      district,
      province,
      postalCode,
      countryCode,
      requestedDefault,
      daysAgo,
    ] = row;
    const existingDefault = await client.query(
      `SELECT id FROM user_addresses
       WHERE user_id=$1 AND is_default=TRUE AND deleted_at IS NULL
       LIMIT 1`,
      [userId],
    );
    const isDefault = requestedDefault && existingDefault.rowCount === 0;
    row[12] = isDefault;
    await client.query(
      `INSERT INTO user_addresses(
         id,user_id,label,recipient_name,phone,address_line1,address_line2,ward,district,
         province,postal_code,country_code,is_default,created_at,updated_at,deleted_at
       ) VALUES(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
         NOW()-make_interval(days => $14::int),NOW(),NULL
       )
       ON CONFLICT(id) DO UPDATE SET
         user_id=EXCLUDED.user_id,label=EXCLUDED.label,recipient_name=EXCLUDED.recipient_name,
         phone=EXCLUDED.phone,address_line1=EXCLUDED.address_line1,address_line2=EXCLUDED.address_line2,
         ward=EXCLUDED.ward,district=EXCLUDED.district,province=EXCLUDED.province,
         postal_code=EXCLUDED.postal_code,country_code=EXCLUDED.country_code,
         is_default=EXCLUDED.is_default,updated_at=NOW(),deleted_at=NULL`,
      row,
    );
  }
}

async function seedSessionsAndAuthHistory(client) {
  const sessionTokens = [1, 2, 3, 4].map((number) =>
    sha256(`demo-refresh-session-00${number}`),
  );
  await client.query(
    'DELETE FROM auth_sessions WHERE refresh_token_hash = ANY($1::varchar[])',
    [sessionTokens],
  );
  const resetHashes = [1, 2, 3, 4].map((number) =>
    sha256(`demo-reset-token-${number}`),
  );
  await client.query(
    'DELETE FROM password_reset_tokens WHERE token_hash = ANY($1::varchar[])',
    [resetHashes],
  );

  const sessions = [
    [
      crypto.randomUUID(),
      USER_ID.U1,
      IDS.families[0],
      'Chrome on Windows — old Buyer session (revoked)',
      '127.0.0.1',
      'demo-refresh-session-001',
      'BUYER',
      'REVOKED',
      3,
    ],
    [
      crypto.randomUUID(),
      USER_ID.U3,
      IDS.families[1],
      'Chrome on Windows — old Seller session (revoked)',
      '127.0.0.1',
      'demo-refresh-session-002',
      'SELLER',
      'REVOKED',
      4,
    ],
    [
      crypto.randomUUID(),
      USER_ID.U3,
      IDS.families[2],
      'Android — old Buyer mode session (revoked)',
      '127.0.0.1',
      'demo-refresh-session-003',
      'BUYER',
      'REVOKED',
      6,
    ],
    [
      crypto.randomUUID(),
      USER_ID.U4,
      IDS.families[3],
      'Android — expired Seller session',
      '127.0.0.1',
      'demo-refresh-session-004',
      'SELLER',
      'EXPIRED',
      9,
    ],
  ];

  for (const [
    id,
    userId,
    family,
    device,
    ip,
    token,
    mode,
    status,
    daysAgo,
  ] of sessions) {
    await client.query(
      `INSERT INTO auth_sessions(
         id,user_id,refresh_token_hash,token_family,device_info,ip_address,expires_at,active_mode,
         revoked_at,replaced_by_session_id,created_at,last_used_at
       ) VALUES(
         $1,$2,$3,$4,$5,$6,
         CASE WHEN $7='EXPIRED' THEN NOW()-INTERVAL '1 day' ELSE NOW()+INTERVAL '3 days' END,
         $8,
         CASE WHEN $7='REVOKED' THEN NOW()-make_interval(days => $9::int) ELSE NULL END,
         NULL,NOW()-make_interval(days => $9::int),NOW()-make_interval(days => $9::int)
       )
       ON CONFLICT(id) DO UPDATE SET
         user_id=EXCLUDED.user_id,refresh_token_hash=EXCLUDED.refresh_token_hash,
         token_family=EXCLUDED.token_family,device_info=EXCLUDED.device_info,
         ip_address=EXCLUDED.ip_address,expires_at=EXCLUDED.expires_at,active_mode=EXCLUDED.active_mode,
         revoked_at=EXCLUDED.revoked_at,replaced_by_session_id=NULL,
         created_at=EXCLUDED.created_at,last_used_at=EXCLUDED.last_used_at`,
      [id, userId, sha256(token), family, device, ip, status, mode, daysAgo],
    );
  }

  const resetUsers = [USER_ID.U1, USER_ID.U2, USER_ID.U3, USER_ID.U5];
  for (let i = 0; i < resetUsers.length; i++) {
    await client.query(
      `INSERT INTO password_reset_tokens(
         id,user_id,token_hash,expires_at,used_at,requested_ip,created_at
       ) VALUES($1,$2,$3,NOW()-INTERVAL '1 day',NOW()-INTERVAL '2 days','127.0.0.1',NOW()-INTERVAL '3 days')
       ON CONFLICT(id) DO UPDATE SET
         user_id=EXCLUDED.user_id,token_hash=EXCLUDED.token_hash,
         expires_at=EXCLUDED.expires_at,used_at=EXCLUDED.used_at,
         requested_ip=EXCLUDED.requested_ip,created_at=EXCLUDED.created_at`,
      [crypto.randomUUID(), resetUsers[i], sha256(`demo-reset-token-${i + 1}`)],
    );
  }

  const attempts = [
    [crypto.randomUUID(), 'admin@nexus.local', true, '127.0.0.1', 40],
    [crypto.randomUUID(), 'demo.buyer01@nexus.local', false, '127.0.0.1', 45],
    [crypto.randomUUID(), 'demo.buyer01@nexus.local', true, '127.0.0.1', 44],
    [crypto.randomUUID(), 'demo.buyer02@nexus.local', false, '127.0.0.1', 50],
  ];
  for (const [id, username, succeeded, ip, minutesAgo] of attempts) {
    await client.query(
      `INSERT INTO login_attempts(id,normalized_username,succeeded,ip_address,attempted_at)
       SELECT $1::uuid,$2::varchar,$3::boolean,$4::inet,NOW()-make_interval(mins => $5::int)
       WHERE NOT EXISTS (
         SELECT 1 FROM login_attempts
         WHERE normalized_username=$2::varchar AND succeeded=$3::boolean AND ip_address=$4::inet
       )`,
      [id, username, succeeded, ip, minutesAgo],
    );
  }
}

async function seedReputationFixtures(client, adminId) {
  const [buyer1, buyer2, seller1, seller2] = USERS.map((user) => user.id);

  // These are four fake local projections normally delivered by Commerce/Auction events.
  // Remove only known SEED-* fixtures from older versions, then reinsert the canonical set.
  const legacyDemoTransactionIds = [
    'SEED-ORDER-DEMO-001',
    'SEED-ORDER-DEMO-002',
    'SEED-AUCTION-DEMO-001',
    'SEED-ORDER-DEMO-003',
    'SEED-ORDER-DEMO-004',
    'SEED-ORDER-DEMO-005',
    'SEED-ORDER-DEMO-006',
    'SEED-ORDER-DEMO-007',
    'SEED-AUCTION-DEMO-002',
    'SEED-ORDER-DEMO-008',
    'SEED-ORDER-DEMO-009',
  ];
  await client.query(
    'DELETE FROM reputation_transactions WHERE transaction_id = ANY($1::varchar[])',
    [legacyDemoTransactionIds],
  );
  const transactions = [
    ['ORDER', 'SEED-ORDER-DEMO-001', buyer1, seller1, 'COMPLETED', 5],
    ['ORDER', 'SEED-ORDER-DEMO-002', buyer2, seller2, 'COMPLETED', 4],
    ['AUCTION', 'SEED-AUCTION-DEMO-001', buyer1, seller2, 'SETTLED', 3],
    ['ORDER', 'SEED-ORDER-DEMO-004', buyer1, seller1, 'COMPLETED', 1],
  ];

  for (const [
    type,
    transactionId,
    buyerId,
    sellerId,
    outcome,
    daysAgo,
  ] of transactions) {
    await client.query(
      `INSERT INTO reputation_transactions(
         transaction_type,transaction_id,buyer_user_id,seller_user_id,outcome,
         completed_at,source_event_id,created_at
       ) VALUES(
         $1,$2,$3,$4,$5,
         NOW()-make_interval(days => $6::int),$7,
         NOW()-make_interval(days => $6::int)
       )
       ON CONFLICT(transaction_type,transaction_id) DO UPDATE SET
         buyer_user_id=EXCLUDED.buyer_user_id,seller_user_id=EXCLUDED.seller_user_id,
         outcome=EXCLUDED.outcome,completed_at=EXCLUDED.completed_at,
         source_event_id=EXCLUDED.source_event_id`,
      [
        type,
        transactionId,
        buyerId,
        sellerId,
        outcome,
        daysAgo,
        `DEMO-EVENT-${transactionId}`,
      ],
    );
  }

  const ratingIds = randomIds(4);
  const disputeIds = randomIds(3);
  const ratings = [
    [
      ratingIds[0],
      'ORDER',
      'SEED-ORDER-DEMO-001',
      buyer1,
      seller1,
      5,
      'Demo active rating for a completed order.',
      'ACTIVE',
      'SUPPORT-DEMO-CASE-001',
      5,
    ],
    [
      ratingIds[1],
      'ORDER',
      'SEED-ORDER-DEMO-002',
      buyer2,
      seller2,
      2,
      'Demo rating removed after review.',
      'REMOVED',
      'SUPPORT-DEMO-CASE-002',
      4,
    ],
    [
      ratingIds[2],
      'AUCTION',
      'SEED-AUCTION-DEMO-001',
      buyer1,
      seller2,
      3,
      'Demo rating awaiting dispute resolution.',
      'FLAGGED',
      'SUPPORT-DEMO-CASE-003',
      3,
    ],
    [
      ratingIds[3],
      'ORDER',
      'SEED-ORDER-DEMO-001',
      seller1,
      buyer1,
      4,
      'Demo reciprocal seller feedback for Buyer One.',
      'ACTIVE',
      null,
      5,
    ],
  ];

  // Remove only the seed-owned disputes/ratings and any rating tuples that would
  // conflict with them. Also remove any Buyer One rating made against ORDER-DEMO-004
  // by a previous API test, so that transaction remains a repeatable POST-rating happy path.
  const seededRatingTypes = ratings.map((row) => row[1]);
  const seededRatingTransactions = ratings.map((row) => row[2]);
  const seededRaters = ratings.map((row) => row[3]);
  const seededTuplesSql = `SELECT x.transaction_type,x.transaction_id,x.rater_user_id
    FROM unnest($1::varchar[],$2::varchar[],$3::uuid[])
    AS x(transaction_type,transaction_id,rater_user_id)`;
  await client.query(
    `DELETE FROM reputation_disputes d
     WHERE d.external_dispute_id LIKE 'SUPPORT-DEMO-CASE-%'
        OR d.rating_id IN (
          SELECT r.id FROM user_ratings r
          WHERE (r.transaction_type,r.transaction_id,r.rater_user_id) IN (${seededTuplesSql})
             OR (r.transaction_type='ORDER' AND r.transaction_id='SEED-ORDER-DEMO-004' AND r.rater_user_id=$4)
        )`,
    [seededRatingTypes, seededRatingTransactions, seededRaters, USER_ID.U1],
  );
  await client.query(
    `DELETE FROM user_ratings r
     WHERE (r.transaction_type,r.transaction_id,r.rater_user_id) IN (${seededTuplesSql})
        OR (r.transaction_type='ORDER' AND r.transaction_id='SEED-ORDER-DEMO-004' AND r.rater_user_id=$4)`,
    [seededRatingTypes, seededRatingTransactions, seededRaters, USER_ID.U1],
  );

  for (const [
    id,
    type,
    transactionId,
    raterId,
    ratedId,
    score,
    comment,
    status,
    disputeId,
    daysAgo,
  ] of ratings) {
    await client.query(
      `INSERT INTO user_ratings(
         id,transaction_type,transaction_id,rater_user_id,rated_user_id,
         score,comment,status,dispute_id,submitted_at,updated_at
       ) VALUES(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,
         NOW()-make_interval(days => $10::int),
         NOW()-make_interval(days => $10::int)
       )
       ON CONFLICT(id) DO UPDATE SET
         transaction_type=EXCLUDED.transaction_type,transaction_id=EXCLUDED.transaction_id,
         rater_user_id=EXCLUDED.rater_user_id,rated_user_id=EXCLUDED.rated_user_id,
         score=EXCLUDED.score,comment=EXCLUDED.comment,status=EXCLUDED.status,
         dispute_id=EXCLUDED.dispute_id,submitted_at=EXCLUDED.submitted_at,updated_at=EXCLUDED.updated_at`,
      [
        id,
        type,
        transactionId,
        raterId,
        ratedId,
        score,
        comment,
        status,
        disputeId,
        daysAgo,
      ],
    );
  }

  await client.query(
    `DELETE FROM reputation_penalties
     WHERE user_id=ANY($1::uuid[])
       AND penalty_type=ANY($2::varchar[])`,
    [
      USERS.map((user) => user.id),
      [
        'BID_RESTRICTION_DEMO',
        'REVOKED_DEMO',
        'EXPIRED_DEMO',
        'AUCTION_CREATE_RESTRICTION_DEMO',
      ],
    ],
  );
  const penaltyIds = randomIds(4);
  const penaltyRows = [
    [
      penaltyIds[0],
      buyer2,
      'BID_RESTRICTION_DEMO',
      'Demo active restriction used to test AUCTION.BID eligibility.',
      -5,
      ['AUCTION.BID'],
      'ACTIVE',
      7,
    ],
    [
      penaltyIds[1],
      seller1,
      'REVOKED_DEMO',
      'Demo revoked penalty record.',
      -2,
      ['AUCTION.CREATE'],
      'REVOKED',
      -2,
    ],
    [
      penaltyIds[2],
      seller2,
      'EXPIRED_DEMO',
      'Demo expired restriction record.',
      -1,
      ['AUCTION.BID'],
      'EXPIRED',
      -1,
    ],
    [
      penaltyIds[3],
      seller2,
      'AUCTION_CREATE_RESTRICTION_DEMO',
      'Demo active restriction used to test AUCTION.CREATE eligibility.',
      -3,
      ['AUCTION.CREATE'],
      'ACTIVE',
      3,
    ],
  ];
  for (const [
    id,
    userId,
    type,
    reason,
    delta,
    actions,
    status,
    daysFromNow,
  ] of penaltyRows) {
    await client.query(
      `INSERT INTO reputation_penalties(
         id,user_id,penalty_type,reason,score_delta,restricted_actions,
         restriction_until,status,created_by,created_at
       ) VALUES(
         $1,$2,$3,$4,$5,$6::jsonb,
         CASE WHEN $7='REVOKED' THEN NOW()-INTERVAL '1 day'
              WHEN $7='EXPIRED' THEN NOW()-INTERVAL '1 day'
              ELSE NOW()+make_interval(days => $8::int) END,
         $7,$9,NOW()-INTERVAL '2 days'
       )
       ON CONFLICT(id) DO UPDATE SET
         user_id=EXCLUDED.user_id,penalty_type=EXCLUDED.penalty_type,reason=EXCLUDED.reason,
         score_delta=EXCLUDED.score_delta,restricted_actions=EXCLUDED.restricted_actions,
         restriction_until=EXCLUDED.restriction_until,status=EXCLUDED.status,
         created_by=EXCLUDED.created_by,created_at=EXCLUDED.created_at`,
      [
        id,
        userId,
        type,
        reason,
        delta,
        JSON.stringify(actions),
        status,
        daysFromNow,
        adminId,
      ],
    );
  }

  await client.query(
    `DELETE FROM reputation_adjustments
     WHERE user_id=ANY($1::uuid[]) AND reason=ANY($2::varchar[])`,
    [
      USERS.map((user) => user.id),
      [
        'Demo adjustment: positive reputation adjustment.',
        'Demo adjustment: negative reputation adjustment.',
        'Demo adjustment: seller reputation adjustment.',
        'Demo adjustment: corrective adjustment.',
      ],
    ],
  );
  const adjustmentIds = randomIds(4);
  const adjustments = [
    [
      adjustmentIds[0],
      buyer1,
      2,
      'Demo adjustment: positive reputation adjustment.',
    ],
    [
      adjustmentIds[1],
      buyer2,
      -1,
      'Demo adjustment: negative reputation adjustment.',
    ],
    [
      adjustmentIds[2],
      seller1,
      3,
      'Demo adjustment: seller reputation adjustment.',
    ],
    [adjustmentIds[3], seller2, -2, 'Demo adjustment: corrective adjustment.'],
  ];
  for (const [id, userId, delta, reason] of adjustments) {
    await client.query(
      `INSERT INTO reputation_adjustments(id,user_id,adjusted_by,delta,reason,created_at)
       VALUES($1,$2,$3,$4,$5,NOW()-INTERVAL '2 days')
       ON CONFLICT(id) DO UPDATE SET
         user_id=EXCLUDED.user_id,adjusted_by=EXCLUDED.adjusted_by,
         delta=EXCLUDED.delta,reason=EXCLUDED.reason,created_at=EXCLUDED.created_at`,
      [id, userId, adminId, delta, reason],
    );
  }

  const disputes = [
    [
      disputeIds[0],
      'SUPPORT-DEMO-CASE-001',
      ratingIds[0],
      'UPHELD',
      'Demo case resolved: original rating upheld.',
      adminId,
      4,
      5,
    ],
    [
      disputeIds[1],
      'SUPPORT-DEMO-CASE-002',
      ratingIds[1],
      'REMOVED',
      'Demo case resolved: rating removed.',
      adminId,
      3,
      4,
    ],
    [
      disputeIds[2],
      'SUPPORT-DEMO-CASE-003',
      ratingIds[2],
      null,
      null,
      null,
      null,
      3,
    ],
  ];
  for (const [
    id,
    externalId,
    ratingId,
    outcome,
    note,
    resolvedBy,
    resolvedDaysAgo,
    createdDaysAgo,
  ] of disputes) {
    await client.query(
      `INSERT INTO reputation_disputes(
         id,external_dispute_id,rating_id,outcome,resolution_note,resolved_by,resolved_at,created_at
       ) VALUES(
         $1,$2,$3,$4,$5,$6,
         CASE WHEN $7::int IS NULL THEN NULL ELSE NOW()-make_interval(days => $7::int) END,
         NOW()-make_interval(days => $8::int)
       )
       ON CONFLICT(id) DO UPDATE SET
         external_dispute_id=EXCLUDED.external_dispute_id,rating_id=EXCLUDED.rating_id,
         outcome=EXCLUDED.outcome,resolution_note=EXCLUDED.resolution_note,
         resolved_by=EXCLUDED.resolved_by,resolved_at=EXCLUDED.resolved_at,created_at=EXCLUDED.created_at`,
      [
        id,
        externalId,
        ratingId,
        outcome,
        note,
        resolvedBy,
        resolvedDaysAgo,
        createdDaysAgo,
      ],
    );
  }

  return [adminId, ...USERS.map((user) => user.id)];
}

async function seedAuditAndPublishedOutbox(client, adminId) {
  // Remove only this seed's already-published demo events; never touch live/unpublished outbox rows.
  await client.query(
    `DELETE FROM outbox_events
     WHERE payload->>'demo'='true'
       AND event_id=ANY($1::varchar[])
       AND published_at IS NOT NULL`,
    [
      [
        'DemoSeedUserCreated',
        'SellerUpgradeApproved',
        'SellerUpgradeRequested',
      ],
    ],
  );

  // Audit logs are append-only by schema; new clean databases receive four representative fixtures.
  const rows = [
    [
      IDS.audits[0],
      adminId,
      'DemoSeedCreated',
      'USER',
      USER_ID.U1,
      { seed: 'identity-demo-v3', roles: ['BUYER'] },
    ],
    [
      IDS.audits[1],
      adminId,
      'DemoSeedCreated',
      'USER',
      USER_ID.U3,
      { seed: 'identity-demo-v3', roles: ['BUYER', 'SELLER'] },
    ],
    [
      IDS.audits[2],
      adminId,
      'DemoSeedCreated',
      'USER',
      USER_ID.U7,
      { seed: 'identity-demo-v3', roles: ['SUPPORT_STAFF'] },
    ],
    [
      IDS.audits[3],
      adminId,
      'DemoPendingSellerUpgradePrepared',
      'SELLER_UPGRADE_REQUEST',
      IDS.sellerRequests[1],
      { demo: true, status: 'PENDING' },
    ],
  ];
  for (const [id, actor, action, entityType, entityId, details] of rows) {
    // Audit is append-only; never update/delete pre-existing audit rows.
    await client.query(
      `INSERT INTO audit_logs(id,actor_user_id,action,entity_type,entity_id,details,ip_address,created_at)
       SELECT $1::uuid,$2::uuid,$3::varchar,$4::varchar,$5::varchar,$6::jsonb,'127.0.0.1'::inet,NOW()-INTERVAL '2 days'
       WHERE NOT EXISTS (
         SELECT 1 FROM audit_logs
         WHERE action=$3::varchar AND entity_type=$4::varchar
           AND details=$6::jsonb
       )`,
      [id, actor, action, entityType, entityId, JSON.stringify(details)],
    );
  }

  const events = [
    [
      IDS.outbox[0],
      'DemoSeedUserCreated',
      'USER',
      USER_ID.U1,
      { userId: USER_ID.U1, roles: ['BUYER'], demo: true },
    ],
    [
      IDS.outbox[1],
      'DemoSeedUserCreated',
      'USER',
      USER_ID.U3,
      { userId: USER_ID.U3, roles: ['BUYER', 'SELLER'], demo: true },
    ],
    [
      IDS.outbox[2],
      'SellerUpgradeApproved',
      'SELLER_UPGRADE_REQUEST',
      IDS.sellerRequests[0],
      { requestId: IDS.sellerRequests[0], userId: USER_ID.U3, demo: true },
    ],
    [
      IDS.outbox[3],
      'SellerUpgradeRequested',
      'SELLER_UPGRADE_REQUEST',
      IDS.sellerRequests[1],
      {
        requestId: IDS.sellerRequests[1],
        userId: USER_ID.U2,
        status: 'PENDING',
        demo: true,
      },
    ],
  ];
  for (const [id, eventId, aggregateType, aggregateId, payload] of events) {
    // All fixtures are marked published so no real Notification consumer sends demo notifications.
    await client.query(
      `INSERT INTO outbox_events(
         id,event_id,aggregate_type,aggregate_id,payload,occurred_at,published_at,attempts,last_error
       ) VALUES($1,$2,$3,$4,$5::jsonb,NOW()-INTERVAL '2 days',NOW()-INTERVAL '2 days',1,NULL)
       ON CONFLICT(id) DO NOTHING`,
      [id, eventId, aggregateType, aggregateId, JSON.stringify(payload)],
    );
  }
}

async function recalculateSeedSummaries(client, userIds) {
  await client.query(
    `SELECT set_config('app.reputation_source_type','DEMO_SEED_RECALC',TRUE),
            set_config('app.reputation_source_id','identity-demo-v3',TRUE),
            set_config('app.reputation_public_reason','Local demo seed refresh',TRUE)`,
  );

  for (const userId of [...new Set(userIds)]) {
    const transactions = await client.query(
      `SELECT COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE outcome IN ('COMPLETED','SETTLED','SUCCESS'))::int AS succeeded,
         COUNT(*) FILTER (WHERE outcome IN ('FAILED','CANCELLED','PAYMENT_TIMEOUT'))::int AS failed,
         COUNT(*) FILTER (WHERE transaction_type='AUCTION' AND outcome IN ('SETTLED','SUCCESS'))::int AS successful_auctions,
         COUNT(*) FILTER (WHERE transaction_type='AUCTION' AND outcome IN ('FAILED','PAYMENT_TIMEOUT'))::int AS failed_auctions
       FROM reputation_transactions WHERE buyer_user_id=$1 OR seller_user_id=$1`,
      [userId],
    );
    const rating = await client.query(
      `SELECT AVG(score)::numeric AS average
       FROM user_ratings WHERE rated_user_id=$1 AND status='ACTIVE'`,
      [userId],
    );
    const penalty = await client.query(
      `SELECT COALESCE(SUM(score_delta),0)::numeric AS total
       FROM reputation_penalties WHERE user_id=$1 AND status='ACTIVE'`,
      [userId],
    );
    const adjustment = await client.query(
      'SELECT COALESCE(SUM(delta),0)::numeric AS total FROM reputation_adjustments WHERE user_id=$1',
      [userId],
    );

    const tx = transactions.rows[0];
    const average =
      rating.rows[0]?.average == null ? null : Number(rating.rows[0].average);
    const total = Number(tx.total || 0);
    const succeeded = Number(tx.succeeded || 0);
    const ratingComponent = average === null ? 0 : (average - 3) * 10;
    const successRatioComponent = total ? (succeeded / total - 0.5) * 20 : 0;
    const score = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          (50 +
            ratingComponent +
            successRatioComponent +
            Number(penalty.rows[0]?.total || 0) +
            Number(adjustment.rows[0]?.total || 0)) *
            100,
        ) / 100,
      ),
    );

    const config = await client.query(
      `SELECT config_value FROM system_configs WHERE config_key='TRUST_LEVEL_THRESHOLDS'`,
    );
    const configured = config.rows[0]?.config_value;
    const thresholds =
      configured && typeof configured === 'object' && !Array.isArray(configured)
        ? configured
        : { NEW: 0, STANDARD: 40, TRUSTED: 70, EXCELLENT: 90 };
    const trustLevels = Object.entries(thresholds)
      .filter(([, threshold]) => score >= Number(threshold))
      .sort((a, b) => Number(a[1]) - Number(b[1]));
    const trustLevel = trustLevels.length
      ? trustLevels[trustLevels.length - 1][0]
      : 'NEW';

    await client.query(
      `INSERT INTO user_reputation_summaries(
         user_id,score,trust_level,total_transactions,successful_transactions,
         failed_transactions,successful_auctions,failed_auctions,updated_at
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW())
       ON CONFLICT(user_id) DO UPDATE SET
         score=EXCLUDED.score,trust_level=EXCLUDED.trust_level,
         total_transactions=EXCLUDED.total_transactions,
         successful_transactions=EXCLUDED.successful_transactions,
         failed_transactions=EXCLUDED.failed_transactions,
         successful_auctions=EXCLUDED.successful_auctions,
         failed_auctions=EXCLUDED.failed_auctions,updated_at=NOW()`,
      [
        userId,
        score,
        trustLevel,
        total,
        succeeded,
        Number(tx.failed || 0),
        Number(tx.successful_auctions || 0),
        Number(tx.failed_auctions || 0),
      ],
    );
  }
}

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const adminResult = await client.query(
      `SELECT u.id
       FROM users u
       WHERE u.normalized_email='admin@nexus.local'
         AND u.status='ACTIVE' AND u.deleted_at IS NULL
       ORDER BY u.created_at
       LIMIT 1`,
    );
    if (!adminResult.rows[0]) {
      throw new Error(
        'Active admin@nexus.local was not found. Run node tools/setup-identity.cjs first.',
      );
    }
    const adminId = adminResult.rows[0].id;

    // Fail fast when schema is older than the Identity frontend/seller-mode additions.
    const required = await client.query(
      `SELECT
         to_regclass('public.user_addresses') IS NOT NULL AS has_addresses,
         to_regclass('public.user_reputation_history') IS NOT NULL AS has_reputation_history,
         to_regclass('public.seller_upgrade_requests') IS NOT NULL AS has_seller_requests`,
    );
    if (
      !required.rows[0].has_addresses ||
      !required.rows[0].has_reputation_history ||
      !required.rows[0].has_seller_requests
    ) {
      throw new Error(
        'Identity schema is missing frontend-gap/seller workflow tables. Recreate/update the database using the current database/identity-schema.sql, then rerun this demo seed.',
      );
    }
    const sessionColumn = await client.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='auth_sessions' AND column_name='active_mode'`,
    );
    if (!sessionColumn.rowCount) {
      throw new Error(
        'auth_sessions.active_mode is missing. Apply the current schema before running the v3 demo seed.',
      );
    }

    await upsertDemoUsers(client, adminId);
    await seedSellerUpgradeRequests(client, adminId);
    await seedAddresses(client);
    await seedSessionsAndAuthHistory(client);

    const userIds = await seedReputationFixtures(client, adminId);
    await seedAuditAndPublishedOutbox(client, adminId);
    await recalculateSeedSummaries(client, userIds);

    await client.query('COMMIT');

    console.log(
      '\n[identity:seed:demo] Identity demo seed v3 completed (local development only).',
    );
    console.log(`  Database: ${databaseName}`);
    console.log(
      '  Demo password: SEED_DEMO_PASSWORD from the root .env; the seed does not print credentials.',
    );
    console.log(
      '  Demo users: 12 accounts with runtime-generated UUID v4 IDs, plus the seeded admin; existing demo user IDs remain stable across seed reruns.',
    );
    console.log(
      '  BUYER-only examples: demo.buyer01@nexus.local, demo.buyer02@nexus.local, demo.buyer03@nexus.local, demo.buyer04@nexus.local, demo.buyer05@nexus.local',
    );
    console.log(
      '  Dual-mode BUYER + SELLER: demo.seller01@nexus.local, demo.seller02@nexus.local, demo.seller03@nexus.local',
    );
    console.log(
      '  SUPPORT_STAFF examples: demo.support01@nexus.local, demo.support02@nexus.local, demo.support03@nexus.local',
    );
    console.log(
      '  Suspended account (login must be denied): demo.suspended01@nexus.local',
    );
    console.log('  Pending seller request: demo.buyer02@nexus.local');
    console.log('  Rejected seller request: demo.buyer03@nexus.local');
    console.log('  Cancelled seller request: demo.buyer04@nexus.local');
    console.log(
      '  Rating API happy-path fixture: ORDER / SEED-ORDER-DEMO-004 (Buyer One has not rated it in seed).',
    );
    console.log(
      '  Active bid restriction: demo.buyer02@nexus.local; active create-auction restriction: demo.seller02@nexus.local',
    );
    console.log(
      '  No usable reset token is seeded; all demo reset-token fixtures are expired and already used.',
    );
    console.log(
      '  Reminder: demo notifications/watchlists/catalog/commerce/auction/shipping records are owned by their respective services.',
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error(
      '\n[identity:seed:demo] Seed failed; transaction rolled back.',
    );
    console.error(error.stack || error.message || error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    '[identity:seed:demo] Fatal error:',
    error.stack || error.message || error,
  );
  process.exitCode = 1;
});
