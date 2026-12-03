#!/usr/bin/env node
/* Start all Nest apps with per-process ports without changing other services' source files. */
const path = require('node:path');
const { spawn } = require('node:child_process');
const dotenv = require('dotenv');
const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

const production = process.argv.includes('--prod');
const verboseLogs =
  String(process.env.START_ALL_VERBOSE_LOGS || '').toLowerCase() === 'true';
if (
  production &&
  String(process.env.ALLOW_DEV_RESET_TOKEN || '').toLowerCase() !== 'false'
) {
  console.error(
    '[start:all] Production start refused: set ALLOW_DEV_RESET_TOKEN=false in root .env.',
  );
  process.exit(1);
}
const nestCli = path.join(
  root,
  'node_modules',
  '@nestjs',
  'cli',
  'bin',
  'nest.js',
);
if (!production && !require('node:fs').existsSync(nestCli)) {
  console.error('[start:all] Nest CLI not found. Run npm install first.');
  process.exit(1);
}

const commercePort = Number(process.env.COMMERCE_PORT || 3102);
const catalogPort = Number(
  process.env.CATALOG_PORT || (commercePort === 3102 ? 3103 : 3102),
);
const chatPort = Number(process.env.CHAT_PORT || 3108);
const reservedPorts = new Map([
  ['Gateway', Number(process.env.GATEWAY_PORT || 3000)],
  ['Identity', Number(process.env.IDENTITY_PORT || 3101)],
  ['Catalog', catalogPort],
  ['Commerce', commercePort],
  ['Auction', Number(process.env.AUCTION_PORT || 3104)],
  ['Fulfillment', Number(process.env.FULFILLMENT_PORT || 3105)],
  ['Notification', Number(process.env.NOTIFICATION_PORT || 3106)],
  ['Reporting', Number(process.env.REPORTING_PORT || 3107)],
  ['Chat', chatPort],
]);
const namesByPort = new Map();
for (const [name, port] of reservedPorts) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(
      `[start:all] Invalid ${name} port: ${port}. Choose an integer from 1 to 65535.`,
    );
    process.exit(1);
  }
  if (namesByPort.has(port)) {
    console.error(
      `[start:all] Port collision: ${name} and ${namesByPort.get(port)} both use port ${port}. Configure distinct *_PORT values in .env.`,
    );
    process.exit(1);
  }
  namesByPort.set(port, name);
}

// Start all eight upstream services first; keep the frontend-facing Gateway last.
const apps = [
  {
    project: 'identity-service',
    service: 'identity',
    port: Number(process.env.IDENTITY_PORT || 3101),
    env: { IDENTITY_PORT: process.env.IDENTITY_PORT || '3101' },
  },
  {
    project: 'catalog-service',
    service: 'catalog',
    port: catalogPort,
    env: { CATALOG_PORT: String(catalogPort) },
  },
  {
    project: 'commerce-service',
    service: 'commerce',
    port: commercePort,
    env: { COMMERCE_PORT: String(commercePort) },
  },
  {
    project: 'auction-service',
    service: 'auction',
    port: Number(process.env.AUCTION_PORT || 3104),
    env: { AUCTION_PORT: process.env.AUCTION_PORT || '3104' },
  },
  {
    project: 'fulfillment-service',
    service: 'fulfillment',
    port: Number(process.env.FULFILLMENT_PORT || 3105),
    env: {
      FULFILLMENT_PORT: process.env.FULFILLMENT_PORT || '3105',
      ENABLE_OUTBOX_RELAY: 'false',
    },
  },
  {
    project: 'notification-service',
    service: 'notification',
    port: Number(process.env.NOTIFICATION_PORT || 3106),
    env: { NOTIFICATION_PORT: process.env.NOTIFICATION_PORT || '3106' },
  },
  {
    project: 'reporting-service',
    service: 'reporting',
    port: Number(process.env.REPORTING_PORT || 3107),
    env: { REPORTING_PORT: process.env.REPORTING_PORT || '3107' },
  },
  {
    project: 'chat-service',
    service: 'chat',
    port: Number(process.env.CHAT_PORT || 3108),
    env: { CHAT_PORT: process.env.CHAT_PORT || '3108' },
  },
  {
    project: 'api-gateway',
    service: 'gateway',
    port: Number(process.env.GATEWAY_PORT || 3000),
    env: { GATEWAY_PORT: process.env.GATEWAY_PORT || '3000' },
  },
];
const children = new Set();
let demoSeedStarted = false;

/** Keep credentials out of child process environments unless that app needs them. */
function buildChildEnv(app) {
  const env = { ...process.env, ...app.env, PORT: String(app.port) };
  // Setup-only credentials must never reach long-lived service processes.
  delete env.SEED_ADMIN_PASSWORD;
  delete env.SEED_DEMO_PASSWORD;
  delete env.LOCAL_POSTGRES_PASSWORD;
  delete env.RABBITMQ_PASSWORD;
  if (app.project !== 'notification-service') {
    for (const key of [
      'SENDGRID_API_KEY',
      'SENDGRID_WEBHOOK_PUBLIC_KEY',
      'FCM_PROJECT_ID',
      'FCM_CLIENT_EMAIL',
      'FCM_PRIVATE_KEY',
      'DEVICE_TOKEN_ENCRYPTION_KEY',
    ])
      delete env[key];
  }
  if (app.project !== 'commerce-service') {
    for (const key of Object.keys(env)) {
      if (key.startsWith('PAYOS_') || key.startsWith('VNPAY_')) delete env[key];
    }
    for (const key of [
      'PAYMENT_WEBHOOK_SECRET',
      'INVOICE_SIGNING_SECRET',
      'COMMERCE_PAYMENT_CALLBACK_SECRET',
    ])
      delete env[key];
  }
  if (app.project === 'chat-service') {
    const configuredChatUrl = process.env.CHAT_DATABASE_URL;
    const chatUrlNeedsDerivation =
      !configuredChatUrl ||
      /YOUR_POSTGRES_PASSWORD|<your-password>|CHANGE_ME|PLACEHOLDER|GENERATE_/i.test(
        configuredChatUrl,
      );
    if (chatUrlNeedsDerivation) {
      const commerceUrl = process.env.COMMERCE_DATABASE_URL;
      if (
        !commerceUrl ||
        /YOUR_POSTGRES_PASSWORD|<your-password>|CHANGE_ME|PLACEHOLDER|GENERATE_/i.test(
          commerceUrl,
        )
      ) {
        console.error(
          '[start:all] Set CHAT_DATABASE_URL or a valid COMMERCE_DATABASE_URL so Chat can use its own nexus_manual_chat database.',
        );
        process.exit(1);
      }
      try {
        const chatDatabaseUrl = new URL(commerceUrl);
        if (!['postgres:', 'postgresql:'].includes(chatDatabaseUrl.protocol)) {
          throw new Error('COMMERCE_DATABASE_URL is not a PostgreSQL URL');
        }
        chatDatabaseUrl.pathname = '/nexus_manual_chat';
        chatDatabaseUrl.searchParams.delete('schema');
        env.CHAT_DATABASE_URL = chatDatabaseUrl.toString();
      } catch {
        console.error(
          '[start:all] Could not derive CHAT_DATABASE_URL from COMMERCE_DATABASE_URL. Configure a valid PostgreSQL URL for Chat.',
        );
        process.exit(1);
      }
    }
  }
  if (app.project !== 'identity-service') {
    delete env.IDENTITY_DATABASE_URL;
    delete env.DATA_ENCRYPTION_KEY;
  }
  if (app.project !== 'catalog-service') delete env.CATALOG_DATABASE_URL;
  if (app.project !== 'auction-service') delete env.AUCTION_DATABASE_URL;
  if (app.project !== 'commerce-service' && app.project !== 'catalog-service') {
    delete env.COMMERCE_DATABASE_URL;
    delete env.CATALOG_API_URL;
    delete env.CATALOG_API_TIMEOUT_MS;
    delete env.FULFILLMENT_API_URL;
    delete env.FULFILLMENT_API_TIMEOUT_MS;
    delete env.FULFILLMENT_API_TOKEN;
    delete env.INVENTORY_RESERVATION_TTL_MINUTES;
  }
  if (app.project === 'catalog-service') {
    delete env.COMMERCE_DATABASE_URL;
    delete env.CATALOG_API_URL;
    delete env.INVENTORY_RESERVATION_TTL_MINUTES;
  }
  // Keep each service-owned database credential inside its owning process.
  if (app.project !== 'fulfillment-service')
    delete env.FULFILLMENT_DATABASE_URL;
  if (app.project !== 'chat-service') delete env.CHAT_DATABASE_URL;
  if (app.project === 'notification-service') {
    const configuredNotificationUrl = process.env.NOTIFICATION_DATABASE_URL;
    const notificationUrlNeedsDerivation =
      !configuredNotificationUrl ||
      /YOUR_POSTGRES_PASSWORD|<your-password>|CHANGE_ME|PLACEHOLDER|GENERATE_/i.test(
        configuredNotificationUrl,
      );
    if (notificationUrlNeedsDerivation && process.env.COMMERCE_DATABASE_URL) {
      try {
        const notificationUrl = new URL(process.env.COMMERCE_DATABASE_URL);
        if (!['postgres:', 'postgresql:'].includes(notificationUrl.protocol)) {
          throw new Error('COMMERCE_DATABASE_URL is not a PostgreSQL URL');
        }
        notificationUrl.pathname = '/nexus_manual_notification';
        env.NOTIFICATION_DATABASE_URL = notificationUrl.toString();
      } catch {
        console.error(
          '[start:all] Could not derive NOTIFICATION_DATABASE_URL from COMMERCE_DATABASE_URL. Configure a valid PostgreSQL URL for Notification.',
        );
        process.exit(1);
      }
    }
  } else {
    delete env.NOTIFICATION_DATABASE_URL;
  }
  if (app.project === 'reporting-service') {
    const configuredReportingUrl = process.env.REPORTING_DATABASE_URL;
    const reportingUrlNeedsDerivation =
      !configuredReportingUrl ||
      /YOUR_POSTGRES_PASSWORD|<your-password>|CHANGE_ME|PLACEHOLDER|GENERATE_/i.test(
        configuredReportingUrl,
      );
    if (reportingUrlNeedsDerivation && process.env.COMMERCE_DATABASE_URL) {
      try {
        const reportingUrl = new URL(process.env.COMMERCE_DATABASE_URL);
        reportingUrl.pathname = '/nexus_manual_reporting';
        env.REPORTING_DATABASE_URL = reportingUrl.toString();
      } catch {
        console.error(
          '[start:all] Could not derive REPORTING_DATABASE_URL from COMMERCE_DATABASE_URL. Configure a valid PostgreSQL URL for Reporting.',
        );
        process.exit(1);
      }
    }
  } else {
    delete env.REPORTING_DATABASE_URL;
  }
  // These upstreams verify Identity-issued JWTs locally; preserve the same JWT contract.
  const jwtVerifyingApps = [
    'identity-service',
    'commerce-service',
    'catalog-service',
    'auction-service',
    'fulfillment-service',
    'notification-service',
    'reporting-service',
    'chat-service',
  ];
  if (!jwtVerifyingApps.includes(app.project)) {
    delete env.JWT_SECRET;
    delete env.JWT_ISSUER;
    delete env.JWT_AUDIENCE;
  }
  if (
    !['api-gateway', 'identity-service', 'auction-service'].includes(
      app.project,
    )
  )
    delete env.GATEWAY_INTERNAL_SECRET;
  if (app.project !== 'api-gateway') {
    for (const key of Object.keys(env)) {
      if (/^SERVICE_TOKEN_/.test(key)) delete env[key];
    }
    const ownTokenKey = `SERVICE_TOKEN_${app.service.toUpperCase()}`;
    if (process.env[ownTokenKey]) env[ownTokenKey] = process.env[ownTokenKey];
  }
  // Commerce calls Fulfillment directly: its client uses the legacy
  // FULFILLMENT_API_TOKEN name, while Fulfillment validates SERVICE_TOKEN_COMMERCE.
  // Apply this after generic token isolation so only these two processes receive it.
  const commerceServiceToken =
    process.env.SERVICE_TOKEN_COMMERCE || process.env.FULFILLMENT_API_TOKEN;
  if (app.project === 'commerce-service' && commerceServiceToken) {
    env.FULFILLMENT_API_TOKEN = commerceServiceToken;
  }
  if (app.project === 'commerce-service' && process.env.SERVICE_TOKEN_AUCTION) {
    env.SERVICE_TOKEN_AUCTION = process.env.SERVICE_TOKEN_AUCTION;
  }
  if (app.project === 'fulfillment-service' && commerceServiceToken) {
    env.SERVICE_TOKEN_COMMERCE = commerceServiceToken;
  }
  if (app.project === 'catalog-service' && process.env.SERVICE_TOKEN_CATALOG) {
    env.FULFILLMENT_API_TOKEN = process.env.SERVICE_TOKEN_CATALOG;
  }
  if (
    app.project === 'fulfillment-service' &&
    process.env.SERVICE_TOKEN_CATALOG
  ) {
    env.SERVICE_TOKEN_CATALOG = process.env.SERVICE_TOKEN_CATALOG;
  }
  return env;
}
let shuttingDown = false;

function isRoutineLog(line) {
  const normalized = line.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '');
  return (
    /\[(RoutesResolver|RouterExplorer)\]/.test(normalized) ||
    /\bDEBUG\s+\[/.test(normalized)
  );
}

function prefixStream(stream, prefix, output) {
  let pending = '';
  stream.on('data', (chunk) => {
    pending += chunk.toString();
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      if (!verboseLogs && isRoutineLog(line)) {
        continue;
      }
      output.write(`[${prefix}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (pending.trim() && (verboseLogs || !isRoutineLog(pending))) {
      output.write(`[${prefix}] ${pending}\n`);
    }
  });
}
function runDemoSeed() {
  if (production || demoSeedStarted) return;
  demoSeedStarted = true;
  const script = path.join(root, 'tools', 'seed-demo-after-start.cjs');
  const child = spawn(process.execPath, [script], {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  });
  child.once('error', (error) => {
    console.error(`[start:all] Demo seed failed to start: ${error.message}`);
    shutdown(1);
  });
  child.once('exit', (code, signal) => {
    if (code !== 0 || signal) {
      console.error(
        `[start:all] Demo seed failed (code=${code ?? 'unknown'}, signal=${signal ?? 'none'}).`,
      );
      shutdown(code || 1);
      return;
    }
    console.log('[start:all] Demo seed completed.');
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    try {
      if (process.platform === 'win32' && child.pid) {
        // Nest CLI launches child Node processes; terminate the complete tree on Windows.
        const killer = spawn(
          'taskkill',
          ['/PID', String(child.pid), '/T', '/F'],
          { stdio: 'ignore', windowsHide: true },
        );
        killer.unref();
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      /* process may already have exited */
    }
  }
  setTimeout(() => {
    for (const child of children) {
      try {
        child.kill('SIGKILL');
      } catch {
        /* process may already have exited */
      }
    }
    process.exit(code);
  }, 1500).unref();
}

process.on('SIGINT', () => shutdown(130));
process.on('SIGTERM', () => shutdown(143));

console.log(
  `[start:all] Mode=${production ? 'production' : 'development/watch'}`,
);
console.log(
  '[start:all] Startup order: Identity + domain services, Chat, Gateway, then local demo seed.',
);
console.log(
  '[start:all] Public frontend URL: http://localhost:' +
    (process.env.GATEWAY_PORT || '3000') +
    '/api/v1',
);
if (!verboseLogs) {
  console.log(
    '[start:all] Routine Nest route and DEBUG logs are hidden; set START_ALL_VERBOSE_LOGS=true to show them.',
  );
}
async function waitForService(app) {
  const probePaths = {
    'identity-service': '/api/v1/health/ready',
    'catalog-service': '/api/v1/health/ready',
    'commerce-service': '/health',
    'auction-service': '/auctions',
    'fulfillment-service': '/api/v1/health/ready',
    'notification-service': '/',
    'reporting-service': '/',
    'chat-service': '/api/v1/health/ready',
    'api-gateway': '/health/live',
  };
  const probePath = probePaths[app.project];
  if (!probePath) return;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline && !shuttingDown) {
    const ready = await new Promise((resolve) => {
      const request = require('node:http').get(
        `http://127.0.0.1:${app.port}${probePath}`,
        { timeout: 1000 },
        (response) => {
          response.resume();
          response.once('end', () =>
            resolve(response.statusCode >= 200 && response.statusCode < 300),
          );
        },
      );
      request.once('error', () => resolve(false));
      request.once('timeout', () => {
        request.destroy();
        resolve(false);
      });
    });
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.error(`[start:all] ${app.project} readiness timeout.`);
  shutdown(1);
}

function startApp(app) {
  const env = buildChildEnv(app);
  if (production) env.NODE_ENV = 'production';
  if (app.project === 'api-gateway') env.GATEWAY_PORT = String(app.port);
  if (app.project === 'commerce-service') env.COMMERCE_PORT = String(app.port);
  const args = production
    ? [path.join(root, 'dist', 'apps', app.project, 'main.js')]
    : [nestCli, 'start', app.project, '--watch'];
  const child = spawn(process.execPath, args, {
    cwd: root,
    env,
    stdio: ['inherit', 'pipe', 'pipe'],
    windowsHide: true,
  });
  children.add(child);
  prefixStream(child.stdout, app.project, process.stdout);
  prefixStream(child.stderr, app.project, process.stderr);
  child.on('error', (error) => {
    console.error(`[${app.project}] Failed to start: ${error.message}`);
    shutdown(1);
  });
  child.on('exit', (code, signal) => {
    children.delete(child);
    if (!shuttingDown && (code !== 0 || signal)) {
      console.error(
        `[${app.project}] exited unexpectedly (code=${code}, signal=${signal}). Stopping the stack.`,
      );
      shutdown(code || 1);
    } else if (!shuttingDown && children.size === 0) {
      shutdown(code || 0);
    }
  });
  return child;
}

async function startApps() {
  const upstreamApps = apps.filter((app) => app.project !== 'api-gateway');
  for (const app of upstreamApps) startApp(app);
  await Promise.all(upstreamApps.map((app) => waitForService(app)));
  if (shuttingDown) return;

  const gateway = apps.find((app) => app.project === 'api-gateway');
  if (!gateway) throw new Error('API Gateway configuration is missing.');
  startApp(gateway);
  await waitForService(gateway);
  if (!shuttingDown) setTimeout(runDemoSeed, 1000).unref();
}

startApps().catch((error) => {
  console.error(`[start:all] Failed to start stack: ${error.message}`);
  shutdown(1);
});
