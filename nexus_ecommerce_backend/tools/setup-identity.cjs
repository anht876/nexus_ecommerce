#!/usr/bin/env node
/* Creates the Identity database (when the PostgreSQL account permits it), applies the SQL schema,
 * seeds roles/privileges/config/admin, and verifies the result. Run from any working directory. */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');
dotenv.config({ path: envPath });

function fail(message, error) {
  console.error(`\n[identity:setup] ${message}`);
  if (error) console.error(error.message || error);
  process.exit(1);
}

function getDatabaseName(connectionString) {
  let parsed;
  try { parsed = new URL(connectionString); }
  catch { throw new Error('IDENTITY_DATABASE_URL is not a valid PostgreSQL URL.'); }
  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!name) throw new Error('IDENTITY_DATABASE_URL must include a database name.');
  // Keep this conservative because database identifiers cannot be SQL parameters.
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error('Database name may contain only letters, numbers and underscores, and must not start with a number.');
  }
  return { name, parsed };
}

async function main() {
  if (!fs.existsSync(envPath)) {
    fail(`Cannot find root .env at ${envPath}. Run node tools/install-identity-stage.cjs first and set IDENTITY_DATABASE_URL.`);
  }
  const connectionString = process.env.IDENTITY_DATABASE_URL;
  const unresolved = (value) => !value || /YOUR_[A-Z0-9_]*PASSWORD|REPLACE_WITH|GENERATE_/i.test(value);
  if (unresolved(connectionString)) {
    fail('Set a real IDENTITY_DATABASE_URL in the monorepo root .env; replace the YOUR_POSTGRES_PASSWORD placeholder first.');
  }
  if (unresolved(process.env.DATA_ENCRYPTION_KEY)) {
    fail('Set DATA_ENCRYPTION_KEY to a real Base64-encoded 32-byte key before setup.');
  }
  const encryptionKey = Buffer.from(process.env.DATA_ENCRYPTION_KEY, 'base64');
  if (encryptionKey.length !== 32) {
    fail('DATA_ENCRYPTION_KEY must decode from Base64 to exactly 32 bytes.');
  }
  if (unresolved(process.env.JWT_SECRET) || process.env.JWT_SECRET.length < 32) {
    fail('Set JWT_SECRET to a real random secret with at least 32 characters. Run npm run gateway:setup first if using the combined environment template.');
  }
  if (unresolved(process.env.SEED_ADMIN_PASSWORD)) {
    fail('Replace SEED_ADMIN_PASSWORD with a strong local password before running Identity setup.');
  }

  let parsedInfo;
  try { parsedInfo = getDatabaseName(connectionString); }
  catch (error) { fail('Invalid database URL.', error); }
  const { name: databaseName, parsed } = parsedInfo;

  // Connect to maintenance database to create the target database if it does not exist.
  const maintenance = new URL(parsed.toString());
  maintenance.pathname = '/postgres';
  // `schema` is not a PostgreSQL client option (it is used by some ORM URL formats).
  maintenance.searchParams.delete('schema');
  const adminPool = new Pool({ connectionString: maintenance.toString(), connectionTimeoutMillis: 7000, max: 1 });
  try {
    const existing = await adminPool.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
    if (existing.rowCount === 0) {
      console.log(`[identity:setup] Database "${databaseName}" does not exist; creating it...`);
      try {
        await adminPool.query(`CREATE DATABASE "${databaseName.replace(/"/g, '""')}"`);
      } catch (error) {
        if (error.code !== '42P04') throw error; // another process created it concurrently
      }
    } else {
      console.log(`[identity:setup] Database "${databaseName}" already exists.`);
    }
  } catch (error) {
    fail('Could not connect to PostgreSQL maintenance database or create the target database. Check that PostgreSQL is running and the .env credentials are correct. Creating a database requires CREATEDB permission (the local postgres account normally has it).', error);
  } finally {
    await adminPool.end().catch(() => undefined);
  }

  const schemaPath = path.join(root, 'database', 'identity-schema.sql');
  if (!fs.existsSync(schemaPath)) fail(`SQL schema not found at ${schemaPath}. Copy the database folder into the workspace root.`);
  const schema = fs.readFileSync(schemaPath, 'utf8');
  const targetUrl = new URL(connectionString);
  targetUrl.searchParams.delete('schema');
  const databasePool = new Pool({ connectionString: targetUrl.toString(), connectionTimeoutMillis: 7000, max: 2 });
  try {
    console.log('[identity:setup] Applying Identity SQL schema (safe to re-run)...');
    await databasePool.query(schema);
  } catch (error) {
    fail('Applying database/identity-schema.sql failed. Review the PostgreSQL error above. No seed was run.', error);
  } finally {
    await databasePool.end().catch(() => undefined);
  }

  console.log('[identity:setup] Seeding roles, privileges, system configs and local admin...');
  const seed = spawnSync(process.execPath, [path.join(root, 'tools', 'seed-identity.cjs')], {
    cwd: root, env: process.env, stdio: 'inherit', windowsHide: true,
  });
  if (seed.error) fail('Could not start the seed process.', seed.error);
  if (seed.status !== 0) fail(`Seed script exited with code ${seed.status}.`);

  console.log('[identity:setup] Verifying required tables and seed counts...');
  const verify = spawnSync(process.execPath, [path.join(root, 'tools', 'verify-identity.cjs')], {
    cwd: root, env: process.env, stdio: 'inherit', windowsHide: true,
  });
  if (verify.error) fail('Could not start the verification process.', verify.error);
  if (verify.status !== 0) fail(`Verification failed (exit code ${verify.status}).`);

  console.log('\n[identity:setup] COMPLETE. Database, schema and seed data are ready.');
}

main().catch((error) => fail('Unexpected setup error.', error));
