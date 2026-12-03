#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const CONFIRMATION = 'I_UNDERSTAND_DEMO_DATA';
const REQUIRED_VARS = [
  'IDENTITY_DATABASE_URL',
  'CATALOG_DATABASE_URL',
  'COMMERCE_DATABASE_URL',
  'AUCTION_DATABASE_URL',
  'FULFILLMENT_DATABASE_URL',
  'IDENTITY_API_BASE_URL',
  'CATALOG_API_BASE_URL',
  'FULFILLMENT_API_BASE_URL',
  'SEED_ADMIN_EMAIL',
  'DATA_ENCRYPTION_KEY',
  'SEED_ADMIN_PASSWORD',
  'SEED_DEMO_PASSWORD',
];
const STEPS = [
  ['commerce:seed', 'Commerce reference data'],
  ['identity:seed:demo', 'Identity demo accounts'],
  ['catalog:seed:demo', 'Catalog products, images, inventory, and activation'],
  ['promotions:seed:demo', 'Commerce promotions'],
  ['auction:seed', 'Auctions and bids'],
  ['seed:demo:commerce', 'Commerce orders and payments'],
  ['fulfillment:seed:demo', 'Fulfillment shipments'],
];

function validateConfiguration() {
  if (process.env.DEMO_SEED_CONFIRM !== CONFIRMATION) {
    throw new Error(
      `Refusing deploy demo seed. Set DEMO_SEED_CONFIRM=${CONFIRMATION} explicitly.`,
    );
  }

  const missing = REQUIRED_VARS.filter((name) => {
    const value = process.env[name];
    return (
      !value || /YOUR_[A-Z0-9_]*PASSWORD|REPLACE_WITH|GENERATE_/i.test(value)
    );
  });
  const encryptionKey = Buffer.from(
    process.env.DATA_ENCRYPTION_KEY || '',
    'base64',
  );
  if (
    encryptionKey.length !== 32 &&
    !missing.some((name) => name.startsWith('DATA_ENCRYPTION_KEY'))
  ) {
    missing.push('DATA_ENCRYPTION_KEY (must decode to 32 bytes)');
  }
  if (missing.length > 0) {
    throw new Error(
      `Missing or placeholder configuration: ${missing.join(', ')}.`,
    );
  }
}

function runNpm(script) {
  return new Promise((resolve, reject) => {
    const npm = process.env.npm_execpath;
    const command = npm
      ? process.execPath
      : process.platform === 'win32'
        ? 'npm.cmd'
        : 'npm';
    const args = npm ? [npm, 'run', script] : ['run', script];
    const child = spawn(command, args, {
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...process.env,
        DEMO_SEED_ORCHESTRATOR: '1',
      },
      stdio: 'inherit',
      windowsHide: true,
      shell: !npm && process.platform === 'win32',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else {
        reject(
          new Error(
            `${script} failed (code=${code ?? 'unknown'}, signal=${signal ?? 'none'})`,
          ),
        );
      }
    });
  });
}

async function main() {
  validateConfiguration();
  console.log('[demo:deploy] Confirmation accepted. Starting ordered seed.');

  for (let index = 0; index < STEPS.length; index += 1) {
    const [script, label] = STEPS[index];
    console.log(`\n[${index + 1}/${STEPS.length}] ${label} (${script})`);
    await runNpm(script);
  }

  console.log('\n[demo:deploy] SUCCESS: shared live demo data is ready.');
  console.log(
    '[demo:deploy] Re-run is supported; demo-owned records are reconciled by stable keys.',
  );
}

main().catch((error) => {
  console.error(`[demo:deploy] FAILED: ${error.message || error}`);
  process.exitCode = 1;
});
