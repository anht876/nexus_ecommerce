#!/usr/bin/env node
const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const url = process.env.IDENTITY_DATABASE_URL;
if (!url) {
  console.error('[identity:verify] Missing IDENTITY_DATABASE_URL in root .env');
  process.exit(1);
}
const pool = new Pool({
  connectionString: url,
  connectionTimeoutMillis: 7000,
  max: 1,
});

async function main() {
  const expectedTables = [
    'users',
    'roles',
    'privileges',
    'user_roles',
    'role_privileges',
    'auth_sessions',
    'password_reset_tokens',
    'login_attempts',
    'audit_logs',
    'outbox_events',
    'system_configs',
    'reputation_transactions',
    'user_reputation_summaries',
    'user_ratings',
    'reputation_penalties',
    'reputation_adjustments',
    'reputation_disputes',
    'user_addresses',
    'user_reputation_history',
    'seller_upgrade_requests',
  ];
  const tableRows = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name = ANY($1::text[])`,
    [expectedTables],
  );
  const foundTables = new Set(tableRows.rows.map((r) => r.table_name));
  const missingTables = expectedTables.filter((name) => !foundTables.has(name));
  const privilegeResult = await pool.query(
    'SELECT COUNT(*)::int AS count FROM privileges',
  );
  const extensionPrivilegeResult = await pool.query(
    'SELECT code FROM privileges WHERE code = ANY($1::text[])',
    [
      [
        'SELLER_APPLICATION.SUBMIT',
        'SELLER_APPLICATION.VIEW_OWN',
        'SELLER_APPLICATION.REVIEW',
        'PROMOTION.MANAGE',
        'REPORT.VIEW',
      ],
    ],
  );
  const reportAdminMapping = await pool.query(
    "SELECT 1 FROM roles r JOIN role_privileges rp ON rp.role_id=r.id JOIN privileges p ON p.id=rp.privilege_id WHERE r.code='ADMIN' AND p.code='REPORT.VIEW'",
  );
  const sellerRoleMappings = await pool.query(
    "SELECT r.code AS role_code,p.code AS privilege_code FROM roles r JOIN role_privileges rp ON rp.role_id=r.id JOIN privileges p ON p.id=rp.privilege_id WHERE p.code='SELLER_APPLICATION.REVIEW' AND r.code IN ('ADMIN','SUPPORT_STAFF')",
  );
  const configResult = await pool.query(
    'SELECT COUNT(*)::int AS count FROM system_configs',
  );
  const rolesResult = await pool.query(
    `SELECT code FROM roles WHERE is_system=TRUE AND is_deleted=FALSE ORDER BY code`,
  );
  const adminResult = await pool.query(
    `SELECT id,status FROM users WHERE normalized_email='admin@nexus.local' AND deleted_at IS NULL`,
  );
  const privilegeCount = Number(privilegeResult.rows[0]?.count || 0);
  const configCount = Number(configResult.rows[0]?.count || 0);
  const roleCodes = new Set(rolesResult.rows.map((r) => r.code));
  const expectedRoles = ['ADMIN', 'BUYER', 'SELLER', 'SUPPORT_STAFF', 'USER'];
  const missingRoles = expectedRoles.filter((r) => !roleCodes.has(r));

  console.log('\nIdentity database verification:');
  console.log(
    `  Required tables: ${foundTables.size}/${expectedTables.length}`,
  );
  console.log(
    `  Privilege codes: ${privilegeCount}/71 expected (65 SRS + 3 seller-application extensions + 1 Commerce promotion + 1 Reporting extension + 1 Catalog admin extension)`,
  );
  console.log(
    `  Required module extension privileges: ${extensionPrivilegeResult.rows.length}/5 expected`,
  );
  console.log(
    `  REPORT.VIEW assigned to ADMIN: ${reportAdminMapping.rowCount === 1 ? 'yes' : 'NO'}`,
  );
  console.log(
    `  Seller reviewer roles: ${sellerRoleMappings.rows.length}/2 expected (ADMIN + SUPPORT_STAFF)`,
  );
  console.log(`  System roles: ${roleCodes.size}/5 expected`);
  console.log(`  System configs: ${configCount}/57 expected`);
  console.log(
    `  Local admin: ${adminResult.rows[0] ? `found (${adminResult.rows[0].status})` : 'NOT FOUND'}`,
  );

  const problems = [];
  if (missingTables.length)
    problems.push(`Missing tables: ${missingTables.join(', ')}`);
  if (privilegeCount !== 71)
    problems.push(
      `Expected 71 privilege codes (65 SRS + 3 seller-application extensions + 1 Commerce promotion + 1 Reporting extension + 1 Catalog admin extension) but found ${privilegeCount}`,
    );
  if (extensionPrivilegeResult.rows.length !== 5)
    problems.push(
      'Missing one or more seller/Commerce/Reporting privilege extensions',
    );
  if (reportAdminMapping.rowCount !== 1)
    problems.push(
      'REPORT.VIEW must be assigned to the ADMIN role for Reporting endpoints protected by PrivilegeGuard',
    );
  if (sellerRoleMappings.rows.length !== 2)
    problems.push(
      'SELLER_APPLICATION.REVIEW must be assigned to ADMIN and SUPPORT_STAFF',
    );
  if (configCount !== 57)
    problems.push(`Expected 57 system configs but found ${configCount}`);
  if (missingRoles.length)
    problems.push(`Missing system roles: ${missingRoles.join(', ')}`);
  if (!adminResult.rows[0]) problems.push('admin@nexus.local was not seeded');
  if (problems.length) {
    console.error('\n[identity:verify] FAILED:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('\n[identity:verify] PASSED');
  }
}

main()
  .catch((error) => {
    console.error(
      '[identity:verify] Database verification failed:',
      error.message || error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => undefined);
  });
