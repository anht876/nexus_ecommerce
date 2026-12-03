#!/usr/bin/env node
/**
 * Creates the Catalog database (if the PostgreSQL account has CREATEDB),
 * applies ordered SQL migrations and optionally seeds demo data.
 *
 * Usage:
 *   node tools/setup-catalog.cjs                  # full setup + seed
 *   node tools/setup-catalog.cjs --migrate-only   # apply migrations, skip seed
 *   node tools/setup-catalog.cjs --no-seed        # same as --migrate-only
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

const databaseUrl = process.env.CATALOG_DATABASE_URL;
const migrateOnly =
  process.argv.includes('--migrate-only') || process.argv.includes('--no-seed');
const migrationDirectory = path.join(root, 'database', 'catalog-migrations');
const migrationTable = 'catalog_schema_migrations';
const advisoryLockId = 734621002; // unique per service — do NOT reuse the commerce value

function getDatabaseInfo(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('CATALOG_DATABASE_URL is not a valid PostgreSQL URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('CATALOG_DATABASE_URL must use the postgres or postgresql protocol.');
  }

  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!name) throw new Error('CATALOG_DATABASE_URL must include a database name.');
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(
      'Database name must start with a letter or underscore and contain only letters, numbers, and underscores.',
    );
  }
  return { name, parsed };
}

async function createDatabaseIfMissing(databaseInfo) {
  const maintenanceUrl = new URL(databaseInfo.parsed.toString());
  maintenanceUrl.pathname = '/postgres';
  maintenanceUrl.searchParams.delete('schema');

  const adminPool = new Pool({
    connectionString: maintenanceUrl.toString(),
    connectionTimeoutMillis: 7000,
    max: 1,
  });
  try {
    const existing = await adminPool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [databaseInfo.name],
    );
    if (existing.rowCount === 0) {
      console.log(`[catalog:setup] Creating database "${databaseInfo.name}"...`);
      try {
        await adminPool.query(`CREATE DATABASE "${databaseInfo.name}"`);
      } catch (error) {
        if (error.code !== '42P04') throw error; // ignore concurrent-create race
      }
    } else {
      console.log(`[catalog:setup] Database "${databaseInfo.name}" already exists.`);
    }
  } finally {
    await adminPool.end();
  }
}

function getMigrations(skipSeed) {
  if (!fs.existsSync(migrationDirectory)) {
    throw new Error(`Migration directory not found: ${migrationDirectory}`);
  }

  const files = fs
    .readdirSync(migrationDirectory)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const versions = new Set();
  return files
    .filter((f) => {
      // Skip seed file when requested
      if (skipSeed && f.includes('seed')) return false;
      return true;
    })
    .map((file) => {
      const match = /^(\d{3,})_[a-z0-9_]+\.sql$/.exec(file);
      if (!match)
        throw new Error(`Invalid migration filename "${file}". Expected NNN_description.sql.`);
      if (versions.has(match[1]))
        throw new Error(`Duplicate migration version "${match[1]}".`);
      versions.add(match[1]);
      const sql = fs.readFileSync(path.join(migrationDirectory, file), 'utf8');
      return {
        version: match[1],
        name: file,
        sql,
        checksum: createHash('sha256').update(sql).digest('hex'),
      };
    });
}

async function migrate(connectionString, migrations) {
  const targetUrl = new URL(connectionString);
  targetUrl.searchParams.delete('schema');
  const pool = new Pool({
    connectionString: targetUrl.toString(),
    connectionTimeoutMillis: 7000,
    max: 2,
  });
  try {
    const client = await pool.connect();
    let lockAcquired = false;
    try {
      await client.query('SELECT pg_advisory_lock($1)', [advisoryLockId]);
      lockAcquired = true;

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.${migrationTable} (
          version    VARCHAR(32)  PRIMARY KEY,
          name       VARCHAR(255) NOT NULL UNIQUE,
          checksum   CHAR(64)     NOT NULL,
          applied_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
        )
      `);

      for (const migration of migrations) {
        const result = await client.query(
          `SELECT name, checksum FROM public.${migrationTable} WHERE version = $1`,
          [migration.version],
        );
        if (result.rowCount > 0) {
          const applied = result.rows[0];
          if (applied.name !== migration.name || applied.checksum !== migration.checksum) {
            throw new Error(
              `Applied migration "${migration.name}" was changed or renamed. ` +
                'Add a new migration instead of modifying existing ones.',
            );
          }
          continue;
        }

        console.log(`[catalog:migrate] Applying ${migration.name}...`);
        await client.query('BEGIN');
        try {
          await client.query(migration.sql);
          await client.query(
            `INSERT INTO public.${migrationTable} (version, name, checksum) VALUES ($1, $2, $3)`,
            [migration.version, migration.name, migration.checksum],
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
      console.log(`[catalog:migrate] ${migrations.length} migration(s) are up to date.`);
    } finally {
      if (lockAcquired) await client.query('SELECT pg_advisory_unlock($1)', [advisoryLockId]);
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function verifyTables(connectionString) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000, max: 1 });
  const required = [
    'catalog.categories',
    'catalog.products',
    'catalog.product_skus',
    'catalog.product_images',
    'catalog.product_catalog_projection',
    'catalog.product_reviews',
    'catalog.outbox_events',
    'catalog.product_status_audit',
    'catalog.product_active_references',
    'catalog.catalog_configs',          // ← THÊM DÒNG NÀY
  ];
  try {
    for (const table of required) {
      const [schema, tbl] = table.split('.');
      const rows = await pool.query(
        `SELECT 1 FROM information_schema.tables
         WHERE table_schema = $1 AND table_name = $2`,
        [schema, tbl],
      );
      if (rows.rowCount === 0) throw new Error(`Required table ${table} is missing.`);
    }
    console.log('[catalog:setup] All required tables verified ✓');
  } finally {
    await pool.end();
  }
}

async function main() {
  if (!databaseUrl || databaseUrl.includes('<your-password>')) {
    throw new Error(
      'Set CATALOG_DATABASE_URL in the monorepo root .env.\n' +
        'Example: CATALOG_DATABASE_URL=postgresql://postgres:<password>@localhost:5432/nexus_catalog',
    );
  }

  const databaseInfo = getDatabaseInfo(databaseUrl);

  if (!migrateOnly) {
    await createDatabaseIfMissing(databaseInfo);
  }

  const migrations = getMigrations(migrateOnly);
  await migrate(databaseUrl, migrations);
  await verifyTables(databaseUrl);

  console.log('\n[catalog:setup] COMPLETE. Catalog database, schema and seed data are ready.');
}

main().catch((error) => {
  console.error(`\n[catalog:setup] ${error.message || error}`);
  process.exitCode = 1;
});
