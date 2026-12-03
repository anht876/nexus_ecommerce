#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

async function main() {
  const connectionString = process.env.COMMERCE_DATABASE_URL;
  if (!connectionString || connectionString.includes('<your-password>')) {
    throw new Error('Set COMMERCE_DATABASE_URL in the monorepo root .env (see .env.commerce.example).');
  }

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

main().catch((error) => {
  console.error(`\n[commerce:seed] ${error.message || error}`);
  process.exitCode = 1;
});
