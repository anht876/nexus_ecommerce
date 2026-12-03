#!/usr/bin/env node
/* Creates the Reporting database when requested and applies ordered SQL migrations. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

function isPlaceholderDatabaseUrl(value) {
  return !value || /YOUR_POSTGRES_PASSWORD|<your-password>|CHANGE_ME|PLACEHOLDER|GENERATE_/i.test(value);
}

function resolveReportingDatabaseUrl(env = process.env) {
  const configured = env.REPORTING_DATABASE_URL;
  if (!isPlaceholderDatabaseUrl(configured)) return configured;

  if (!env.COMMERCE_DATABASE_URL || isPlaceholderDatabaseUrl(env.COMMERCE_DATABASE_URL)) {
    throw new Error(
      'Set REPORTING_DATABASE_URL or configure a valid COMMERCE_DATABASE_URL in the root .env. ' +
      'Reporting uses its own nexus_manual_reporting database; its URL is derived at runtime when omitted.',
    );
  }

  let reportingUrl;
  try {
    reportingUrl = new URL(env.COMMERCE_DATABASE_URL);
  } catch {
    throw new Error('COMMERCE_DATABASE_URL is not a valid URL; cannot derive REPORTING_DATABASE_URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(reportingUrl.protocol)) {
    throw new Error('COMMERCE_DATABASE_URL must use the postgres or postgresql protocol to derive Reporting URL.');
  }
  reportingUrl.pathname = '/nexus_manual_reporting';
  reportingUrl.searchParams.delete('schema');
  return reportingUrl.toString();
}

// Do not persist the derived URL in the shared .env; keep it local to this setup process.
const databaseUrl = resolveReportingDatabaseUrl();

const migrateOnly = process.argv.includes('--migrate-only');
const migrationDirectory = path.join(root, 'database', 'reporting-migrations');
const migrationTable = 'reporting_schema_migrations';
const advisoryLockId = 734622001;

function getDatabaseInfo(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('REPORTING_DATABASE_URL is not a valid PostgreSQL URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('REPORTING_DATABASE_URL must use the postgres or postgresql protocol.');
  }

  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!name) throw new Error('REPORTING_DATABASE_URL must include a database name.');
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error('Database name must start with a letter or underscore and contain only letters, numbers, and underscores.');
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
    const existing = await adminPool.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseInfo.name]);
    if (existing.rowCount === 0) {
      console.log(`[reporting:setup] Creating database "${databaseInfo.name}"...`);
      try {
        await adminPool.query(`CREATE DATABASE "${databaseInfo.name}"`);
      } catch (error) {
        if (error.code !== '42P04') throw error;
      }
    } else {
      console.log(`[reporting:setup] Database "${databaseInfo.name}" already exists.`);
    }
  } finally {
    await adminPool.end();
  }
}

function getMigrations() {
  if (!fs.existsSync(migrationDirectory)) {
    throw new Error(`Migration directory not found: ${migrationDirectory}`);
  }

  return fs
    .readdirSync(migrationDirectory)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => {
      const fullPath = path.join(migrationDirectory, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const hash = createHash('sha256').update(sql).digest('hex');
      return { file, fullPath, sql, hash };
    });
}

async function applyMigrations(databaseInfo) {
  const pool = new Pool({
    connectionString: databaseInfo.parsed.toString(),
    connectionTimeoutMillis: 7000,
    max: 1,
  });

  try {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [advisoryLockId]);
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS public.${migrationTable} (
            version VARCHAR(255) PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            checksum VARCHAR(64) NOT NULL
          );
        `);

        const appliedResult = await client.query(`SELECT version, checksum FROM public.${migrationTable}`);
        const applied = new Map(appliedResult.rows.map((r) => [r.version, r.checksum]));

        const migrations = getMigrations();
        for (const migration of migrations) {
          const recordedChecksum = applied.get(migration.file);
          if (recordedChecksum) {
            if (recordedChecksum !== migration.hash) {
              throw new Error(`Checksum mismatch for already applied migration: ${migration.file}`);
            }
            continue;
          }

          console.log(`[reporting:migrate] Applying ${migration.file}...`);
          await client.query('BEGIN');
          try {
            await client.query(migration.sql);
            await client.query(
              `INSERT INTO public.${migrationTable} (version, checksum) VALUES ($1, $2)`,
              [migration.file, migration.hash]
            );
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          }
        }

        console.log(`[reporting:migrate] ${migrations.length} migration(s) are up to date.`);
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [advisoryLockId]);
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const databaseInfo = getDatabaseInfo(databaseUrl);

  if (!migrateOnly) {
    await createDatabaseIfMissing(databaseInfo);
  }

  await applyMigrations(databaseInfo);
  console.log('[reporting:setup] Reporting database migrations are ready.');
}

main().catch((err) => {
  console.error('[reporting:setup] Error:', err.message || err);
  process.exit(1);
});
