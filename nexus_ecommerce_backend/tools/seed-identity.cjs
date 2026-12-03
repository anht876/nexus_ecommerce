const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const databaseUrl = process.env.IDENTITY_DATABASE_URL;
const unresolved = (value) =>
  !value || /YOUR_[A-Z0-9_]*PASSWORD|REPLACE_WITH|GENERATE_/i.test(value);
if (unresolved(databaseUrl))
  throw new Error(
    'Set a real IDENTITY_DATABASE_URL in root .env; replace the PostgreSQL password placeholder first.',
  );
const configuredAdminPassword = process.env.SEED_ADMIN_PASSWORD;
if (unresolved(configuredAdminPassword)) {
  throw new Error(
    'Set SEED_ADMIN_PASSWORD to a strong non-placeholder password before running the Identity seed.',
  );
}
const keyValue = process.env.DATA_ENCRYPTION_KEY || '';
if (unresolved(keyValue))
  throw new Error(
    'Set DATA_ENCRYPTION_KEY to a real Base64-encoded 32-byte key.',
  );
const key = Buffer.from(keyValue, 'base64');
if (key.length !== 32)
  throw new Error('DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
const pool = new Pool({ connectionString: databaseUrl });

const privileges = [
  ['AUTH.LOGIN', 'Login to the system'],
  ['AUTH.LOGOUT', 'Logout from the system'],
  ['PROFILE.VIEW', 'View own profile'],
  ['PROFILE.UPDATE', 'Update own profile'],
  ['PROFILE.CHANGE_PASSWORD', 'Change own password'],
  ['PROFILE.RESET_PASSWORD', 'Reset forgotten password'],
  ['USER.CREATE', 'Create user account'],
  ['USER.UPDATE', 'Update user information'],
  ['USER.DELETE', 'Delete user account'],
  ['USER.VIEW', 'View user details'],
  ['USER.LIST', 'View user list'],
  ['USER.CHANGE_PASSWORD', 'Change user password'],
  ['USER.REPUTATION.VIEW', 'View user reputation'],
  ['USER.REPUTATION.ADJUST', 'Adjust user reputation'],
  ['ROLE.CREATE', 'Create role'],
  ['ROLE.UPDATE', 'Update role'],
  ['ROLE.DELETE', 'Delete role'],
  ['ROLE.VIEW', 'View role details'],
  ['ROLE.LIST', 'View role list'],
  [
    'PROMOTION.MANAGE',
    'Create, update, list and delete Commerce discount campaigns',
  ],
  ['REPORT.VIEW', 'View aggregated reports and export report data'],
  ['SELLER_APPLICATION.SUBMIT', 'Submit a seller upgrade request'],
  [
    'SELLER_APPLICATION.VIEW_OWN',
    'View and cancel own seller upgrade requests',
  ],
  ['SELLER_APPLICATION.REVIEW', 'Review seller upgrade requests'],
  ['PRODUCT.CREATE', 'Create product'],
  ['PRODUCT.UPDATE', 'Update product'],
  ['PRODUCT.DELETE', 'Delete product'],
  ['PRODUCT.ADMIN', 'Manage products owned by other sellers'],
  ['PRODUCT.VIEW', 'View product details'],
  ['PRODUCT.LIST', 'View product list'],
  ['PRODUCT.SEARCH', 'Search products'],
  ['CATEGORY.CREATE', 'Create category'],
  ['CATEGORY.UPDATE', 'Update category'],
  ['CATEGORY.DELETE', 'Delete category'],
  ['CATEGORY.VIEW', 'View category details'],
  ['CATEGORY.LIST', 'View category list'],
  ['CART.CREATE', 'Create shopping cart'],
  ['CART.UPDATE', 'Update cart items'],
  ['CART.REMOVE_ITEM', 'Remove cart item'],
  ['CART.VIEW', 'View shopping cart'],
  ['CHECKOUT.START', 'Start checkout process'],
  ['ORDER.CREATE', 'Create order'],
  ['ORDER.CANCEL', 'Cancel order'],
  ['ORDER.VIEW', 'View order details'],
  ['ORDER.LIST', 'View order list/history'],
  ['ORDER.REFUND', 'Request or process refund'],
  ['AUCTION.CREATE', 'Create auction'],
  ['AUCTION.UPDATE', 'Update auction configuration'],
  ['AUCTION.CANCEL', 'Cancel auction'],
  ['AUCTION.ADMIN_CANCEL', 'Admin force cancel auction'],
  ['AUCTION.VIEW', 'View auction details'],
  ['AUCTION.LIST', 'View auction list'],
  ['AUCTION.BID', 'Place bid'],
  ['AUCTION.VIEW_BID_HISTORY', 'View bid history'],
  ['SHIPPING.QUOTE', 'Get shipping fee quote'],
  ['SHIPPING.CREATE_SHIPMENT', 'Create shipment'],
  ['SHIPPING.VIEW_SHIPMENT', 'View shipment details'],
  ['SHIPPING.UPDATE_STATUS', 'Update shipment status'],
  ['SHIPPING.MANUAL_OVERRIDE', 'Manual shipment override'],
  ['REPUTATION.VIEW', 'View reputation summary'],
  ['REPUTATION.RATE', 'Rate transaction partner'],
  ['REPUTATION.PENALTY.VIEW', 'View penalty history'],
  ['REPUTATION.PENALTY.APPLY', 'Apply reputation penalty'],
  ['NOTIFICATION.VIEW', 'View notification history'],
  ['NOTIFICATION.MANAGE_PREFERENCE', 'Manage notification preferences'],
  ['EVENT_LOG.VIEW', 'View event log list'],
  ['EVENT_LOG.VIEW_DETAIL', 'View event log details'],
  ['AUDIT_LOG.VIEW', 'View audit logs'],
  ['SYSTEM.CONFIG.VIEW', 'View system configuration'],
  ['SYSTEM.CONFIG.UPDATE', 'Update system configuration'],
  ['SYSTEM.HEALTH.VIEW', 'View system health status'],
  // Seller upgrade extension privileges are declared once above.
];

const configs = [
  ['SYSTEM_ENV', 'DEV', 'System environment (DEV / STAGING / PROD)'],
  ['SYSTEM_TIMEZONE', 'UTC', 'System default time zone'],
  ['SESSION_TIMEOUT_MINUTES', 30, 'User session timeout'],
  ['MAX_LOGIN_ATTEMPTS', 5, 'Maximum failed login attempts'],
  ['PASSWORD_POLICY', 'STANDARD', 'Password validation rules'],
  ['ACCESS_TOKEN_EXPIRY_MINUTES', 60, 'Access token expiration time'],
  ['ALLOW_SELF_REGISTRATION', true, 'Allow users to self-register'],
  ['DEFAULT_USER_ROLE', 'BUYER', 'Default role assigned to new users'],
  ['USER_SOFT_DELETE', true, 'Use soft delete for user accounts'],
  ['DEFAULT_ROLE_PRIVILEGES', 'READ_ONLY', 'Default privileges for new roles'],
  [
    'PRODUCT_STATUSES',
    ['DRAFT', 'ACTIVE', 'INACTIVE'],
    'Supported product statuses',
  ],
  ['MAX_PRODUCT_IMAGES', 5, 'Maximum images per product'],
  [
    'ALLOW_PRODUCT_DELETE_WITH_ORDER',
    false,
    'Allow deleting product with orders',
  ],
  ['PRODUCT_AUCTION_ENABLED', true, 'Allow products to be listed in auctions'],
  ['CATEGORY_MAX_LEVEL', 3, 'Maximum category hierarchy depth'],
  [
    'ALLOW_CATEGORY_DELETE_WITH_PRODUCT',
    false,
    'Allow deleting category with products',
  ],
  ['CATEGORY_DEFAULT_SORT', 'NAME_ASC', 'Default category sort order'],
  ['MAX_ACTIVE_CART_PER_USER', 1, 'Maximum active cart per user'],
  ['CART_EXPIRATION_DAYS', 7, 'Cart expiration time'],
  ['ALLOW_GUEST_CART', true, 'Allow guest users to have carts'],
  ['CART_MERGE_ON_LOGIN', true, 'Merge guest cart on login'],
  ['CHECKOUT_PRICE_REVALIDATION', true, 'Recalculate price during checkout'],
  ['CHECKOUT_TIMEOUT_MINUTES', 15, 'Checkout timeout'],
  ['ORDER_IDEMPOTENCY_ENABLED', true, 'Enable idempotent order creation'],
  ['PAYMENT_PROVIDER', 'STRIPE', 'Payment gateway provider'],
  ['PAYMENT_RETRY_LIMIT', 3, 'Maximum payment retries attempts'],
  ['PAYMENT_CALLBACK_TIMEOUT_MINUTES', 10, 'Payment callback timeout'],
  [
    'PAYMENT_IDEMPOTENCY_WINDOW_MINUTES',
    60,
    'Idempotency window for callbacks',
  ],
  ['AUCTION_MIN_DURATION_MINUTES', 60, 'Minimum auction duration'],
  ['AUCTION_MAX_DURATION_HOURS', 168, 'Maximum auction duration'],
  ['DEFAULT_BID_INCREMENT', 10, 'Default bid increment value'],
  ['MAX_ACTIVE_AUCTIONS_PER_SELLER', 5, 'Max active auctions per seller'],
  ['ANTI_SNIPING_ENABLED', true, 'Enable anti-sniping'],
  [
    'ANTI_SNIPING_EXTENSION_MINUTES',
    5,
    'Extend auction if bid placed near end',
  ],
  ['AUCTION_PAYMENT_DEADLINE_HOURS', 24, 'Payment deadline for auction winner'],
  ['DEFAULT_WAREHOUSE_ID', 'WH_001', 'Default warehouse identifier'],
  [
    'INVENTORY_RESERVATION_TIMEOUT_MINUTES',
    30,
    'Inventory reservation timeout',
  ],
  ['ALLOW_OVERSELL', false, 'Allow overselling inventory'],
  ['MAX_WAREHOUSES_PER_ORDER', 2, 'Max warehouses per order'],
  ['SUPPORTED_CARRIERS', ['GHN', 'GHTK'], 'Supported shipping carriers'],
  ['DEFAULT_CARRIER', 'GHN', 'Default shipping carrier'],
  ['SHIPPING_API_TIMEOUT_MS', 3000, 'Carrier API timeout'],
  ['SHIPPING_RETRY_LIMIT', 3, 'Shipping requests retry limit'],
  ['FREE_SHIPPING_THRESHOLD', 100, 'Order amount for free shipping'],
  ['EMAIL_NOTIFICATION_ENABLED', true, 'Enable email notifications'],
  ['PUSH_NOTIFICATION_ENABLED', true, 'Enable push notifications'],
  ['SMS_NOTIFICATION_ENABLED', false, 'Enable SMS notifications'],
  ['NOTIFICATION_RETRY_LIMIT', 3, 'Notification retries attempts'],
  [
    'TRANSACTIONAL_NOTIFICATION_MANDATORY',
    true,
    'Transactional notifications mandatory',
  ],
  ['MIN_REPUTATION_TO_BID', 40, 'Minimum reputation score to bid'],
  ['MIN_REPUTATION_TO_SELL', 50, 'Minimum reputation score to create auction'],
  ['TRUST_LEVEL_THRESHOLDS', 'CONFIGURED', 'Trust level score thresholds'],
  ['PAYMENT_TIMEOUT_PENALTY_SCORE', 10, 'Penalty score for payment timeout'],
  ['FEATURE_AUCTION_ENABLED', true, 'Enable auction feature'],
  ['FEATURE_MULTI_WAREHOUSE_ENABLED', false, 'Enable multi-warehouse support'],
  ['FEATURE_SMS_NOTIFICATION_ENABLED', false, 'Enable SMS notifications'],
  ['FEATURE_REPUTATION_ENFORCEMENT', true, 'Enable reputation enforcement'],
];

// ADMIN receives SRS Admin privileges plus module extensions for Commerce promotions and Reporting.
// Actor-specific operations such as CART.CREATE, ORDER.CREATE, AUCTION.BID,
// REPUTATION.RATE and NOTIFICATION.MANAGE_PREFERENCE stay with their specified actors.
const ADMIN = [
  'AUTH.LOGIN',
  'AUTH.LOGOUT',
  'PROFILE.VIEW',
  'PROFILE.UPDATE',
  'PROFILE.CHANGE_PASSWORD',
  'PROFILE.RESET_PASSWORD',
  'USER.CREATE',
  'USER.UPDATE',
  'USER.DELETE',
  'USER.VIEW',
  'USER.LIST',
  'USER.CHANGE_PASSWORD',
  'USER.REPUTATION.VIEW',
  'USER.REPUTATION.ADJUST',
  'SELLER_APPLICATION.REVIEW',
  'ROLE.CREATE',
  'ROLE.UPDATE',
  'ROLE.DELETE',
  'ROLE.VIEW',
  'ROLE.LIST',
  'PROMOTION.MANAGE',
  'REPORT.VIEW',
  'PRODUCT.CREATE',
  'PRODUCT.UPDATE',
  'PRODUCT.DELETE',
  'PRODUCT.ADMIN',
  'PRODUCT.VIEW',
  'PRODUCT.LIST',
  'PRODUCT.SEARCH',
  'CATEGORY.CREATE',
  'CATEGORY.UPDATE',
  'CATEGORY.DELETE',
  'CATEGORY.VIEW',
  'CATEGORY.LIST',
  'ORDER.CANCEL',
  'ORDER.VIEW',
  'ORDER.LIST',
  'ORDER.REFUND',
  'AUCTION.CREATE',
  'AUCTION.UPDATE',
  'AUCTION.CANCEL',
  'AUCTION.ADMIN_CANCEL',
  'AUCTION.VIEW',
  'AUCTION.LIST',
  'AUCTION.VIEW_BID_HISTORY',
  'SHIPPING.QUOTE',
  'SHIPPING.CREATE_SHIPMENT',
  'SHIPPING.VIEW_SHIPMENT',
  'SHIPPING.UPDATE_STATUS',
  'SHIPPING.MANUAL_OVERRIDE',
  'REPUTATION.VIEW',
  'REPUTATION.PENALTY.VIEW',
  'REPUTATION.PENALTY.APPLY',
  'NOTIFICATION.VIEW',
  'EVENT_LOG.VIEW',
  'EVENT_LOG.VIEW_DETAIL',
  'AUDIT_LOG.VIEW',
  'SYSTEM.CONFIG.VIEW',
  'SYSTEM.CONFIG.UPDATE',
  'SYSTEM.HEALTH.VIEW',
];
const SUPPORT = [
  'AUTH.LOGIN',
  'AUTH.LOGOUT',
  'PROFILE.VIEW',
  'PROFILE.UPDATE',
  'PROFILE.CHANGE_PASSWORD',
  'PROFILE.RESET_PASSWORD',
  'USER.UPDATE',
  'USER.VIEW',
  'USER.LIST',
  'USER.REPUTATION.VIEW',
  'ROLE.VIEW',
  'ROLE.LIST',
  'SELLER_APPLICATION.REVIEW',
  'PRODUCT.VIEW',
  'PRODUCT.LIST',
  'PRODUCT.SEARCH',
  'CATEGORY.VIEW',
  'CATEGORY.LIST',
  'ORDER.CANCEL',
  'ORDER.VIEW',
  'ORDER.LIST',
  'ORDER.REFUND',
  'AUCTION.VIEW',
  'AUCTION.LIST',
  'AUCTION.VIEW_BID_HISTORY',
  'SHIPPING.QUOTE',
  'SHIPPING.CREATE_SHIPMENT',
  'SHIPPING.VIEW_SHIPMENT',
  'SHIPPING.UPDATE_STATUS',
  'SHIPPING.MANUAL_OVERRIDE',
  'REPUTATION.VIEW',
  'REPUTATION.PENALTY.VIEW',
  'NOTIFICATION.VIEW',
  'EVENT_LOG.VIEW',
  'EVENT_LOG.VIEW_DETAIL',
  'SYSTEM.HEALTH.VIEW',
];
const SELLER = [
  'SELLER_APPLICATION.VIEW_OWN',
  'AUTH.LOGIN',
  'AUTH.LOGOUT',
  'PROFILE.VIEW',
  'PROFILE.UPDATE',
  'PROFILE.CHANGE_PASSWORD',
  'PROFILE.RESET_PASSWORD',
  'PRODUCT.CREATE',
  'PRODUCT.UPDATE',
  'PRODUCT.DELETE',
  'PRODUCT.ADMIN',
  'PRODUCT.VIEW',
  'PRODUCT.LIST',
  'PRODUCT.SEARCH',
  'CATEGORY.VIEW',
  'CATEGORY.LIST',
  'ORDER.VIEW',
  'ORDER.LIST',
  'AUCTION.CREATE',
  'AUCTION.UPDATE',
  'AUCTION.CANCEL',
  'AUCTION.VIEW',
  'AUCTION.LIST',
  'AUCTION.VIEW_BID_HISTORY',
  'SHIPPING.QUOTE',
  'SHIPPING.VIEW_SHIPMENT',
  'REPUTATION.VIEW',
  'REPUTATION.RATE',
  'NOTIFICATION.VIEW',
  'NOTIFICATION.MANAGE_PREFERENCE',
];
const BUYER = [
  'SELLER_APPLICATION.SUBMIT',
  'SELLER_APPLICATION.VIEW_OWN',
  'AUTH.LOGIN',
  'AUTH.LOGOUT',
  'PROFILE.VIEW',
  'PROFILE.UPDATE',
  'PROFILE.CHANGE_PASSWORD',
  'PROFILE.RESET_PASSWORD',
  'PRODUCT.VIEW',
  'PRODUCT.LIST',
  'PRODUCT.SEARCH',
  'CATEGORY.VIEW',
  'CATEGORY.LIST',
  'CART.CREATE',
  'CART.UPDATE',
  'CART.REMOVE_ITEM',
  'CART.VIEW',
  'CHECKOUT.START',
  'ORDER.CREATE',
  'ORDER.CANCEL',
  'ORDER.VIEW',
  'ORDER.LIST',
  'AUCTION.VIEW',
  'AUCTION.LIST',
  'AUCTION.BID',
  'AUCTION.VIEW_BID_HISTORY',
  'SHIPPING.QUOTE',
  'SHIPPING.VIEW_SHIPMENT',
  'REPUTATION.VIEW',
  'REPUTATION.RATE',
  'NOTIFICATION.VIEW',
  'NOTIFICATION.MANAGE_PREFERENCE',
];
const READ_ONLY = [
  'AUTH.LOGIN',
  'AUTH.LOGOUT',
  'PROFILE.VIEW',
  'PROFILE.UPDATE',
  'PROFILE.CHANGE_PASSWORD',
  'PROFILE.RESET_PASSWORD',
  'PRODUCT.VIEW',
  'PRODUCT.LIST',
  'PRODUCT.SEARCH',
  'CATEGORY.VIEW',
  'CATEGORY.LIST',
  'ORDER.VIEW',
  'ORDER.LIST',
  'AUCTION.VIEW',
  'AUCTION.LIST',
  'AUCTION.VIEW_BID_HISTORY',
  'SHIPPING.QUOTE',
  'SHIPPING.VIEW_SHIPMENT',
  'REPUTATION.VIEW',
  'NOTIFICATION.VIEW',
  'SELLER_APPLICATION.SUBMIT', // THÊM
  'SELLER_APPLICATION.VIEW_OWN', // THÊM
];
const rolePrivileges = {
  ADMIN,
  SELLER,
  BUYER,
  SUPPORT_STAFF: SUPPORT,
  USER: READ_ONLY,
};

function encryptIdentity(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

(async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [code, description] of privileges) {
      await client.query(
        `INSERT INTO privileges(code, description) VALUES ($1,$2)
         ON CONFLICT(code) DO UPDATE SET description=EXCLUDED.description`,
        [code, description],
      );
    }
    const roles = [
      [
        'ADMIN',
        'Administrator',
        'Administrative privileges from the SRS actor matrix',
        true,
      ],
      ['SELLER', 'Seller', 'Seller role', true],
      ['BUYER', 'Buyer', 'Buyer role', true],
      [
        'SUPPORT_STAFF',
        'Support Staff',
        'Customer support and dispute handling',
        true,
      ],
      [
        'USER',
        'User',
        'Legacy compatibility role; new self-registered accounts default to BUYER',
        true,
      ],
    ];
    for (const role of roles) {
      await client.query(
        `INSERT INTO roles(code,name,description,is_system) VALUES($1,$2,$3,$4)
         ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,is_system=EXCLUDED.is_system`,
        role,
      );
    }
    for (const [code, value, description] of configs) {
      await client.query(
        `INSERT INTO system_configs(config_key,config_value,description) VALUES($1,$2::jsonb,$3)
         ON CONFLICT(config_key) DO UPDATE SET
           config_value=CASE WHEN EXCLUDED.config_key='DEFAULT_USER_ROLE' THEN EXCLUDED.config_value ELSE system_configs.config_value END,
           description=EXCLUDED.description`,
        [code, JSON.stringify(value), description],
      );
    }
    for (const [roleCode, codes] of Object.entries(rolePrivileges)) {
      const roleResult = await client.query(
        'SELECT id FROM roles WHERE code=$1',
        [roleCode],
      );
      for (const code of codes) {
        await client.query(
          `INSERT INTO role_privileges(role_id,privilege_id)
           SELECT $1,p.id FROM privileges p WHERE p.code=$2
           ON CONFLICT DO NOTHING`,
          [roleResult.rows[0].id, code],
        );
      }
    }
    const email = 'admin@nexus.local';
    // Existing development databases may already contain one of the historical seed phone/identity values.
    // Choose unused candidates before INSERT so the normalized_email upsert is not defeated by a different unique index.
    const usedIdentityResult = await client.query(
      'SELECT phone, identity_number_hash FROM users',
    );
    const usedPhones = new Set(
      usedIdentityResult.rows.map((row) => row.phone).filter(Boolean),
    );
    const usedIdentityHashes = new Set(
      usedIdentityResult.rows
        .map((row) => row.identity_number_hash)
        .filter(Boolean),
    );
    let adminPhone;
    let adminIdentityNumber;
    let adminIdentityHash;
    for (let candidate = 0; candidate < 1_000_000; candidate += 1) {
      const phone = `090${String(candidate).padStart(7, '0')}`;
      const identityNumber = `079099${String(candidate + 1).padStart(6, '0')}`;
      const identityHash = crypto
        .createHmac('sha256', key)
        .update(identityNumber)
        .digest('hex');
      if (!usedPhones.has(phone) && !usedIdentityHashes.has(identityHash)) {
        adminPhone = phone;
        adminIdentityNumber = identityNumber;
        adminIdentityHash = identityHash;
        break;
      }
    }
    if (!adminPhone || !adminIdentityNumber || !adminIdentityHash) {
      throw new Error(
        'Could not find an unused phone/identity value for the local seed administrator.',
      );
    }
    const identityCipher = encryptIdentity(adminIdentityNumber);
    const passwordHash = bcrypt.hashSync(configuredAdminPassword, 12);
    const userResult = await client.query(
      `INSERT INTO users(email,normalized_email,phone,full_name,identity_number_ciphertext,identity_number_hash,gender,address,date_of_birth,password_hash,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE')
       ON CONFLICT(normalized_email) DO UPDATE SET updated_at=NOW()
       RETURNING id`,
      [
        email,
        email,
        adminPhone,
        'Nexus Administrator',
        identityCipher,
        adminIdentityHash,
        'UNSPECIFIED',
        'Nexus',
        '1990-01-01',
        passwordHash,
      ],
    );
    const userId = userResult.rows[0].id;
    await client.query(
      `INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='ADMIN' ON CONFLICT DO NOTHING`,
      [userId],
    );
    await client.query(
      `INSERT INTO user_reputation_summaries(user_id,score,trust_level) VALUES($1,50,'STANDARD') ON CONFLICT(user_id) DO NOTHING`,
      [userId],
    );
    await client.query('COMMIT');
    console.log('Identity seed complete.');
    console.log('Admin email: admin@nexus.local');
    console.log(
      'Admin password: use SEED_ADMIN_PASSWORD from the root .env (not printed for security).',
    );
    console.log('Privileges seeded:', privileges.length);
    console.log('System configs seeded:', configs.length);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Identity seed failed:', error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
