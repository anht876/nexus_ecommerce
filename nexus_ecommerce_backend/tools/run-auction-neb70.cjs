#!/usr/bin/env node
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const { randomUUID, createHmac } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const path = require('node:path');
const pg = require('pg');
const amqp = require('amqplib');

if (process.env.NODE_ENV === 'production') {
  throw new Error('NEB-70 verification refuses NODE_ENV=production.');
}
const root = path.resolve(__dirname, '..');
const composeFile = path.join(root, 'docker-compose.auction-test.yml');
const project = `neb70-${process.pid}`.toLowerCase();
const secret = 'neb70-local-load-test-secret-change-me';
const buyerId = randomUUID();
const sellerId = randomUUID();
let service;
let composeStarted = false;
let composeEnv;
let testUrl;
let rabbitUrl;
const idsPath = path.join(root, '.neb70-auction-ids.json');

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32' && ['npm', 'npx'].includes(command),
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} exited with ${result.status}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function waitForHttp(port, child) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 30000;
    const poll = () => {
      if (child.exitCode !== null)
        return reject(new Error('Auction service exited early.'));
      const socket = require('node:net').createConnection({
        host: '127.0.0.1',
        port,
      });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        if (Date.now() > deadline)
          reject(new Error('Auction HTTP service did not start.'));
        else setTimeout(poll, 300);
      });
    };
    poll();
  });
}

async function waitForAmqp(url) {
  const deadline = Date.now() + 30000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const connection = await amqp.connect(url);
      await connection.close();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`RabbitMQ AMQP listener did not become ready: ${lastError}`);
}

function makeToken() {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const now = Math.floor(Date.now() / 1000);
  const payload = encode({
    sub: buyerId,
    sid: randomUUID(),
    email: 'neb70-load-test@example.invalid',
    fullName: 'NEB70 Load Test',
    roles: ['Buyer'],
    permissions: ['AUCTION.BID'],
    iss: 'nexus-identity-service',
    aud: 'nexus-client',
    iat: now,
    exp: now + 7200,
  });
  const signature = createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

async function seedAuctions() {
  const client = new pg.Client({ connectionString: testUrl });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO auction_eligibility_projection
         (user_id, account_status, reputation_score, trust_level, enforcement_enabled,
          min_reputation_to_bid, min_reputation_to_sell)
       VALUES ($1, 'ACTIVE', 100, 'TRUSTED', false, 40, 50)
       ON CONFLICT (user_id) DO UPDATE SET account_status='ACTIVE', enforcement_enabled=false`,
      [buyerId],
    );
    const ids = Array.from({ length: 3101 }, () => randomUUID());
    const values = [];
    const rows = ids.map((id, index) => {
      const offset = index * 3;
      values.push(id, randomUUID(), sellerId);
      return `($${offset + 1}::uuid,$${offset + 2}::uuid,$${offset + 3}::uuid,100,10,now()-interval '1 minute',now()+interval '2 hours','ACTIVE','PUBLIC')`;
    });
    await client.query(
      `INSERT INTO auctions(id,product_id,seller_id,starting_price,bid_increment,start_at,end_at,status,visibility) VALUES ${rows.join(',')}`,
      values,
    );
    return ids;
  } finally {
    await client.end();
  }
}

async function verifyLoadState(ids) {
  const client = new pg.Client({ connectionString: testUrl });
  await client.connect();
  try {
    const auctionIds = ids.slice(1);
    const result = await client.query(
      `SELECT COUNT(*)::integer AS bid_count,
              COUNT(*) FILTER (WHERE a.current_highest_bid=110
                               AND a.highest_bidder_id=$2)::integer AS consistent_auction_count
       FROM bids b JOIN auctions a ON a.id=b.auction_id
       WHERE b.auction_id=ANY($1::uuid[]) AND b.bidder_id=$2`,
      [auctionIds, buyerId],
    );
    const singleAuctionResult = await client.query(
      `SELECT COUNT(*)::integer AS bid_count,
              MAX(a.current_highest_bid)::text AS highest_bid,
              MAX(a.highest_bidder_id::text) AS highest_bidder
       FROM bids b JOIN auctions a ON a.id=b.auction_id
       WHERE b.auction_id=$1 AND b.bidder_id=$2`,
      [ids[0], buyerId],
    );
    return {
      multipleAuctionBids: Number(result.rows[0].bid_count),
      multipleAuctionsConsistent: Number(
        result.rows[0].consistent_auction_count,
      ),
      singleAuctionBids: Number(singleAuctionResult.rows[0].bid_count),
      singleAuctionHighestBid: singleAuctionResult.rows[0].highest_bid,
      singleAuctionHasBidder:
        singleAuctionResult.rows[0].highest_bidder === buyerId,
      passed:
        Number(result.rows[0].bid_count) >= 3000 &&
        Number(result.rows[0].consistent_auction_count) ===
          Number(result.rows[0].bid_count) &&
        Number(singleAuctionResult.rows[0].bid_count) === 1 &&
        singleAuctionResult.rows[0].highest_bid === '110.00' &&
        singleAuctionResult.rows[0].highest_bidder === buyerId,
    };
  } finally {
    await client.end();
  }
}

function auctionCoverageSummary() {
  const coveragePath = path.join(root, 'coverage', 'coverage-final.json');
  const sourceRoot = `${path.join(root, 'apps', 'auction-service', 'src')}${path.sep}`;
  const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
  let covered = 0;
  let total = 0;
  for (const [filePath, fileCoverage] of Object.entries(coverage)) {
    if (!filePath.startsWith(sourceRoot)) continue;
    const relativePath = path.relative(sourceRoot, filePath);
    const baseName = path.basename(filePath);
    if (
      relativePath.split(path.sep).includes('entities') ||
      baseName === 'main.ts' ||
      baseName === 'data-source.ts' ||
      baseName.endsWith('.module.ts')
    ) {
      continue;
    }
    const statements = Object.values(fileCoverage.s);
    total += statements.length;
    covered += statements.filter((count) => count > 0).length;
  }
  const percent = total === 0 ? 0 : (covered / total) * 100;
  return {
    statements: `${percent.toFixed(2)}%`,
    covered,
    total,
    passed: percent >= 70,
  };
}

async function ensureLoadTestDatabase() {
  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const name = new URL(testUrl).pathname.slice(1);
    const exists = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname=$1',
      [name],
    );
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }

  const sourceModule = await import(
    pathToFileURL(path.join(root, 'dist-tools/auction/database/data-source.js'))
      .href
  );
  const dataSource = sourceModule.createAuctionDataSource(testUrl);
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
  } finally {
    await dataSource.destroy();
  }
}

async function cleanup() {
  if (fs.existsSync(idsPath)) fs.unlinkSync(idsPath);
  const summaryPath = path.join(root, '.neb70-k6-summary.json');
  if (fs.existsSync(summaryPath)) fs.unlinkSync(summaryPath);
  if (service && service.exitCode === null) {
    service.kill('SIGTERM');
    await new Promise((resolve) => service.once('exit', resolve));
  }
  if (composeStarted) {
    spawnSync(
      'docker',
      [
        'compose',
        '-p',
        project,
        '-f',
        composeFile,
        'down',
        '--volumes',
        '--remove-orphans',
      ],
      {
        cwd: root,
        env: composeEnv ?? process.env,
        stdio: 'inherit',
      },
    );
  }
}

async function main() {
  const p95 = process.env.BID_P95_MS;
  const p99 = process.env.BID_P99_MS;
  if (
    !p95 ||
    !p99 ||
    !Number.isFinite(Number(p95)) ||
    !Number.isFinite(Number(p99)) ||
    Number(p95) <= 0 ||
    Number(p99) < Number(p95)
  ) {
    throw new Error(
      'Set BID_P95_MS and BID_P99_MS (positive values, p99 >= p95) before running NEB-70.',
    );
  }
  const postgresPort = await freePort();
  const brokerPort = await freePort();
  const commonEnv = {
    ...process.env,
    POSTGRES_HOST_PORT: String(postgresPort),
    RABBITMQ_HOST_PORT: String(brokerPort),
  };
  composeEnv = commonEnv;
  composeStarted = true;
  try {
    run(
      'docker',
      ['compose', '-p', project, '-f', composeFile, 'up', '-d', '--wait'],
      commonEnv,
    );
  } catch (error) {
    spawnSync(
      'docker',
      ['compose', '-p', project, '-f', composeFile, 'logs', '--no-color'],
      { cwd: root, env: commonEnv, stdio: 'inherit' },
    );
    throw error;
  }
  const baseUrl = `postgresql://postgres:neb70_test_only@127.0.0.1:${postgresPort}/nexus_manual_auction`;
  testUrl = `postgresql://postgres:neb70_test_only@127.0.0.1:${postgresPort}/nexus_test_auction`;
  rabbitUrl = `amqp://neb70:neb70_test_only@127.0.0.1:${brokerPort}`;
  const testEnv = {
    ...commonEnv,
    AUCTION_DATABASE_URL: baseUrl,
    RABBITMQ_URL: rabbitUrl,
    RABBITMQ_USER: 'neb70',
    RABBITMQ_PASSWORD: 'neb70_test_only',
    NODE_ENV: 'test',
  };

  run('npm', ['run', 'auction:setup'], testEnv);
  await waitForAmqp(rabbitUrl);
  run('npm', ['run', 'rabbitmq:setup'], testEnv);
  run('npm', ['run', 'build:auction'], testEnv);

  run(
    'npx',
    [
      'vitest',
      'run',
      '--coverage',
      '--no-file-parallelism',
      'apps/auction-service/src',
      'apps/auction-service/test',
    ],
    testEnv,
  );
  const coverage = auctionCoverageSummary();
  console.log(
    `Auction source statement coverage (excluding entities/main/modules/data-source): ${coverage.statements}`,
  );
  if (!coverage.passed)
    throw new Error('Auction source statement coverage is below the 70% DoD.');

  await ensureLoadTestDatabase();
  const ids = await seedAuctions();
  const port = await freePort();
  const appEnv = {
    ...testEnv,
    AUCTION_DATABASE_URL: testUrl,
    JWT_SECRET: secret,
    PORT: String(port),
    ENABLE_OUTBOX_RELAY: 'false',
  };
  service = spawn(
    process.execPath,
    [path.join(root, 'dist/apps/auction-service/main.js')],
    {
      cwd: root,
      env: appEnv,
      stdio: 'ignore',
      windowsHide: true,
    },
  );
  await waitForHttp(port, service);

  const reportPath = path.join(
    'docsclaude',
    `neb70-load-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  const summaryPath = path.join(root, '.neb70-k6-summary.json');
  const k6Env = {
    ...commonEnv,
    AUCTION_BASE_URL: `http://host.docker.internal:${port}`,
    AUCTION_BID_TOKEN: makeToken(),
    AUCTION_SINGLE_ID: ids[0],
    AUCTION_BID_AMOUNT: '110',
    BID_P95_MS: String(p95),
    BID_P99_MS: String(p99),
  };
  fs.writeFileSync(idsPath, JSON.stringify(ids.slice(1)), { flag: 'wx' });
  const k6Result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--add-host=host.docker.internal:host-gateway',
      '-v',
      `${root}:/workspace`,
      '-w',
      '/workspace',
      '-e',
      `AUCTION_BASE_URL=${k6Env.AUCTION_BASE_URL}`,
      '-e',
      `AUCTION_BID_TOKEN=${k6Env.AUCTION_BID_TOKEN}`,
      '-e',
      `AUCTION_SINGLE_ID=${k6Env.AUCTION_SINGLE_ID}`,
      '-e',
      'AUCTION_BID_AMOUNT=110',
      '-e',
      `BID_P95_MS=${p95}`,
      '-e',
      `BID_P99_MS=${p99}`,
      '-v',
      `${root}/apps/auction-service/load:/load`,
      '-v',
      `${idsPath}:/data/auction-ids.json:ro`,
      'grafana/k6:latest',
      'run',
      '/load/bids.js',
      '--summary-export=/workspace/.neb70-k6-summary.json',
    ],
    {
      cwd: root,
      env: k6Env,
      stdio: 'inherit',
    },
  );

  const summary = fs.existsSync(summaryPath)
    ? JSON.parse(fs.readFileSync(summaryPath, 'utf8'))
    : { metrics: {}, error: 'k6 did not produce its summary file.' };
  if (fs.existsSync(summaryPath)) fs.unlinkSync(summaryPath);
  const databaseVerification = await verifyLoadState(ids);
  const metrics = summary.metrics;
  const thresholdChecks = {
    singleAuctionP95: metrics.single_bid_latency?.['p(95)'] < Number(p95),
    singleAuctionP99: metrics.single_bid_latency?.['p(99)'] < Number(p99),
    multipleAuctionsP95: metrics.multi_bid_latency?.['p(95)'] < Number(p95),
    multipleAuctionsP99: metrics.multi_bid_latency?.['p(99)'] < Number(p99),
    acceptedBidsPerMinute: metrics.accepted_bids?.count >= 3000,
    multiAuctionErrorRate: metrics.multi_bid_errors?.value < 0.01,
    singleAuctionUnexpectedErrorRate:
      metrics.single_unexpected_errors?.value < 0.01,
    databaseStateConsistent: databaseVerification.passed,
  };
  const report = {
    generatedAt: new Date().toISOString(),
    requirements: {
      bidP95Ms: Number(p95),
      bidP99Ms: Number(p99),
      acceptedBidsPerMinute: 3000,
      errorRateMax: 0.01,
    },
    coverage,
    k6: summary.metrics,
    coverage,
    databaseVerification,
    thresholdChecks,
    result:
      k6Result.status === 0 &&
      databaseVerification.passed &&
      Object.values(thresholdChecks).every(Boolean)
        ? 'passed'
        : 'failed',
    commandExitCode: k6Result.status,
  };
  fs.writeFileSync(
    path.join(root, reportPath),
    `${JSON.stringify(report, null, 2)}\n`,
    { flag: 'wx' },
  );
  console.log(`NEB-70 load report: ${reportPath}`);
  if (k6Result.error) throw k6Result.error;
  if (k6Result.status !== 0)
    throw new Error(`k6 thresholds failed with exit code ${k6Result.status}.`);
  if (!databaseVerification.passed)
    throw new Error(
      'PostgreSQL bid state did not match the k6 accepted-bid count.',
    );
  if (Object.values(thresholdChecks).some((passed) => !passed))
    throw new Error(
      'NEB-70 measured values did not meet one or more thresholds.',
    );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(cleanup);
