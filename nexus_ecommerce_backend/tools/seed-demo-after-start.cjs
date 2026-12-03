#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const root = path.resolve(__dirname, '..');
const production = process.argv.includes('--prod');
const identityUrl = `http://127.0.0.1:${process.env.IDENTITY_PORT || 3101}/api/v1`;
const catalogPort =
  process.env.CATALOG_PORT ||
  (Number(process.env.COMMERCE_PORT || 3102) === 3102 ? 3103 : 3102);
const catalogUrl = `http://127.0.0.1:${catalogPort}/api/v1`;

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
      cwd: root,
      env: { ...process.env, NODE_ENV: 'development' },
      stdio: 'inherit',
      windowsHide: true,
      shell: !npm && process.platform === 'win32',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `${script} failed (code=${code ?? 'unknown'}, signal=${signal ?? 'none'})`,
          ),
        );
    });
  });
}

async function waitFor(url, label, timeoutMs = 120000) {
  const started = Date.now();
  let lastError = 'not reachable';
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        console.log(`[demo] ${label} ready.`);
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${label} readiness timeout: ${lastError}`);
}

async function main() {
  if (production) {
    console.log('[demo] Production mode: demo seed skipped.');
    return;
  }
  await waitFor(`${identityUrl}/health/ready`, 'Identity');
  await waitFor(`${catalogUrl}/health/ready`, 'Catalog');
  await runNpm('catalog:seed:demo');
  await runNpm('promotions:seed:demo');
  await runNpm('auction:seed');
  await runNpm('seed:demo:commerce');
  await runNpm('fulfillment:seed:demo');
  console.log(
    '[demo] Identity, Catalog, Promotions, Auction, Commerce, and Fulfillment demo data ready.',
  );
}

main().catch((error) => {
  console.error(`[demo] FAILED: ${error.message}`);
  process.exitCode = 1;
});
