#!/usr/bin/env node
/* Creates the Commerce database when requested and applies ordered SQL migrations. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const ts = require('typescript');
const { DataSource } = require('typeorm');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

const databaseUrl = process.env.COMMERCE_DATABASE_URL;
const migrateOnly = process.argv.includes('--migrate-only');
const migrationDirectory = path.join(root, 'database', 'commerce-migrations');
const migrationTable = 'commerce_schema_migrations';
const advisoryLockId = 734621001;
const typeOrmMigrationDirectory = path.join(
  root,
  'apps',
  'commerce-service',
  'src',
  'database',
  'migrations',
);

function getDatabaseInfo(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('COMMERCE_DATABASE_URL is not a valid PostgreSQL URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('COMMERCE_DATABASE_URL must use the postgres or postgresql protocol.');
  }

  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!name) throw new Error('COMMERCE_DATABASE_URL must include a database name.');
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
      console.log(`[commerce:setup] Creating database "${databaseInfo.name}"...`);
      try {
        await adminPool.query(`CREATE DATABASE "${databaseInfo.name}"`);
      } catch (error) {
        if (error.code !== '42P04') throw error;
      }
    } else {
      console.log(`[commerce:setup] Database "${databaseInfo.name}" already exists.`);
    }
  } finally {
    await adminPool.end();
  }
}

function getMigrations() {
  if (!fs.existsSync(migrationDirectory)) {
    throw new Error(`Migration directory not found: ${migrationDirectory}`);
  }

  const files = fs.readdirSync(migrationDirectory)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const versions = new Set();

  return files.map((file) => {
    const match = /^(\d{3,})_[a-z0-9_]+\.sql$/.exec(file);
    if (!match) throw new Error(`Invalid migration filename "${file}". Expected NNN_description.sql.`);
    if (versions.has(match[1])) throw new Error(`Duplicate migration version "${match[1]}".`);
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
          version VARCHAR(32) PRIMARY KEY,
          name VARCHAR(255) NOT NULL UNIQUE,
          checksum CHAR(64) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
            throw new Error(`Applied migration "${migration.name}" was changed or renamed. Add a new migration instead.`);
          }
          continue;
        }

        console.log(`[commerce:migrate] Applying ${migration.name}...`);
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
      console.log(`[commerce:migrate] ${migrations.length} migration(s) are up to date.`);
    } finally {
      if (lockAcquired) await client.query('SELECT pg_advisory_unlock($1)', [advisoryLockId]);
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function seed(connectionString) {
  const seedPath = path.join(root, 'database', 'commerce-seed.sql');
  const seedSql = fs.readFileSync(seedPath, 'utf8');
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 7000, max: 1 });
  try {
    await pool.query(seedSql);
    console.log('[commerce:seed] Reference data is up to date.');
  } finally {
    await pool.end();
  }
}

async function migrateTypeOrm(connectionString) {
  const migrationFiles = fs.existsSync(typeOrmMigrationDirectory)
    ? fs.readdirSync(typeOrmMigrationDirectory)
        .filter((file) => /^\d{13}-[A-Za-z0-9]+\.ts$/.test(file))
        .sort()
    : [];
  if (migrationFiles.length === 0) return;

  const migrations = migrationFiles.map((file) => {
    const source = fs.readFileSync(path.join(typeOrmMigrationDirectory, file), 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const exports = {};
    new Function('exports', 'require', transpiled)(exports, require);
    const migration = Object.values(exports).find(
      (value) => typeof value === 'function' && value.name !== 'default',
    );
    if (!migration) throw new Error(`No TypeORM migration class exported by ${file}.`);
    return migration;
  });

  const dataSource = new DataSource({
    type: 'postgres',
    url: connectionString,
    synchronize: false,
    migrationsTableName: 'commerce_typeorm_migrations',
    migrations,
  });
  try {
    await dataSource.initialize();
    const applied = await dataSource.runMigrations({ transaction: 'all' });
    for (const migration of applied) {
      console.log(`[commerce:migrate] Applied TypeORM migration ${migration.name}.`);
    }
    console.log('[commerce:migrate] TypeORM migrations are up to date.');
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

async function main() {
  if (!databaseUrl || databaseUrl.includes('<your-password>')) {
    throw new Error('Set COMMERCE_DATABASE_URL in the monorepo root .env (see .env.commerce.example).');
  }

  const databaseInfo = getDatabaseInfo(databaseUrl);
  if (!migrateOnly) await createDatabaseIfMissing(databaseInfo);

  const migrations = getMigrations();
  await migrate(databaseUrl, migrations);
  await migrateTypeOrm(databaseUrl);
  await seed(databaseUrl);
  console.log('[commerce:setup] Commerce database migrations are ready.');
}

main().catch((error) => {
  console.error(`\n[commerce:setup] ${error.message || error}`);
  process.exitCode = 1;
});
