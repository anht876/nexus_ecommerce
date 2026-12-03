#!/usr/bin/env node
/* Merge per-service and combined env templates, then securely initialize shared secrets. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');

function readValue(content, key) {
  const match = content.match(new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm'));
  if (!match) return undefined;
  const value = match[1].trim().replace(/^['"]|['"]$/g, '');
  return value.length ? value : undefined;
}
function setValue(content, key, value) {
  const pattern = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
  if (pattern.test(content)) return content.replace(pattern, `${key}=${value}`);
  return `${content}${content && !content.endsWith('\n') ? '\n' : ''}${key}=${value}\n`;
}
function mergeMissingValues(target, template) {
  for (const line of template.split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match && readValue(target, match[1]) === undefined) target = setValue(target, match[1], match[2]);
  }
  return target;
}

let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const hadExistingEnv = Boolean(env.trim());
for (const filename of ['.env.identity.example', '.env.commerce.example', '.env.gateway.example', '.env.rabbitmq.example', '.env.all.example']) {
  const fullPath = path.join(root, filename);
  if (fs.existsSync(fullPath)) env = mergeMissingValues(env, fs.readFileSync(fullPath, 'utf8'));
}
// Local convenience: one PostgreSQL password can initialize every service-owned
// database URL. Never change a URL that already has a real credential; the
// database name/host/port remain owned by each service's configuration.
// The password is supplied by the developer, never guessed or generated.
const localPgPassword = readValue(env, 'LOCAL_POSTGRES_PASSWORD');
const isPlaceholder = (value) => !value || /^(YOUR_POSTGRES_PASSWORD|REPLACE_WITH|CHANGE_ME|GENERATE_|SET_YOUR_)/i.test(value);
if (localPgPassword && !isPlaceholder(localPgPassword)) {
  for (const key of [
    'IDENTITY_DATABASE_URL', 'CATALOG_DATABASE_URL', 'COMMERCE_DATABASE_URL',
    'AUCTION_DATABASE_URL', 'FULFILLMENT_DATABASE_URL', 'NOTIFICATION_DATABASE_URL',
    'REPORTING_DATABASE_URL', 'CHAT_DATABASE_URL',
  ]) {
    const configured = readValue(env, key);
    if (!configured) continue;
    try {
      const url = new URL(configured);
      if (!['postgres:', 'postgresql:'].includes(url.protocol)) continue;
      if (isPlaceholder(decodeURIComponent(url.password))) {
        url.password = localPgPassword;
        env = setValue(env, key, url.toString());
        console.log(`[gateway:setup] Initialized ${key} from the local PostgreSQL password.`);
      }
    } catch {
      console.warn(`[gateway:setup] WARNING: ${key} is invalid; correct it manually in .env.`);
    }
  }
}

if (!hadExistingEnv) {
  console.log('[gateway:setup] Created root .env from the project env examples. Review all database URLs before starting setup.');
} else {
  console.log('[gateway:setup] Merged missing values from the project env examples without overwriting configured non-empty values.');
}

const existingCommercePort = Number(readValue(env, 'COMMERCE_PORT') || 3103);
const existingCatalogPort = readValue(env, 'CATALOG_PORT');
const desiredCatalogPort = existingCatalogPort
  ? Number(existingCatalogPort)
  : existingCommercePort === 3102 ? 3103 : 3102;

const defaults = {
  GATEWAY_PORT: '3000',
  GATEWAY_HOST: '0.0.0.0',
  GATEWAY_UPSTREAM_TIMEOUT_MS: '10000',
  GATEWAY_MAX_BODY_BYTES: '36700160',
  IDENTITY_PORT: '3101',
  CATALOG_PORT: String(desiredCatalogPort),
  COMMERCE_PORT: String(existingCommercePort),
  AUCTION_PORT: '3104',
  FULFILLMENT_PORT: '3105',
  NOTIFICATION_PORT: '3106',
  REPORTING_PORT: '3107',
  CHAT_PORT: '3108',
  IDENTITY_BASE_URL: `http://127.0.0.1:${readValue(env, 'IDENTITY_PORT') || '3101'}`,
  CATALOG_BASE_URL: `http://127.0.0.1:${desiredCatalogPort}`,
  COMMERCE_BASE_URL: `http://127.0.0.1:${existingCommercePort}`,
  AUCTION_BASE_URL: 'http://127.0.0.1:3104',
  FULFILLMENT_BASE_URL: 'http://127.0.0.1:3105',
  NOTIFICATION_BASE_URL: 'http://127.0.0.1:3106',
  REPORTING_BASE_URL: 'http://127.0.0.1:3107',
  CHAT_BASE_URL: 'http://127.0.0.1:3108',
  CORS_ORIGIN: 'http://localhost:5173,http://localhost:3000',
};
for (const [key, value] of Object.entries(defaults)) {
  if (readValue(env, key) === undefined) env = setValue(env, key, value);
}

// Repair the known 3102/3102 collision when CATALOG_PORT was only inherited from a prior gateway example.
let commercePortNow = Number(readValue(env, 'COMMERCE_PORT') || 3103);
let catalogPortNow = Number(readValue(env, 'CATALOG_PORT') || 3102);
if (commercePortNow === catalogPortNow && commercePortNow === 3102) {
  env = setValue(env, 'CATALOG_PORT', '3103');
  env = setValue(env, 'CATALOG_BASE_URL', 'http://127.0.0.1:3103');
  catalogPortNow = 3103;
  console.log('[gateway:setup] COMMERCE_PORT=3102 is already configured; assigned Catalog to port 3103 to avoid a collision.');
}

// Repair stale loopback base URLs that point at another service's port. This can
// happen when an older .env.gateway.example set Commerce=3103 while the existing
// .env.commerce.example correctly retained COMMERCE_PORT=3102. Keep non-loopback
// URLs untouched so Docker/remote deployment configuration remains user-controlled.
const localServicePorts = {
  identity: Number(readValue(env, 'IDENTITY_PORT') || 3101),
  catalog: Number(readValue(env, 'CATALOG_PORT') || 3102),
  commerce: Number(readValue(env, 'COMMERCE_PORT') || 3103),
  auction: Number(readValue(env, 'AUCTION_PORT') || 3104),
  fulfillment: Number(readValue(env, 'FULFILLMENT_PORT') || 3105),
  notification: Number(readValue(env, 'NOTIFICATION_PORT') || 3106),
  reporting: Number(readValue(env, 'REPORTING_PORT') || 3107),
  chat: Number(readValue(env, 'CHAT_PORT') || 3108),
};
for (const [service, port] of Object.entries(localServicePorts)) {
  const key = `${service.toUpperCase()}_BASE_URL`;
  const value = readValue(env, key);
  if (!value) continue;
  try {
    const url = new URL(value);
    const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
    const currentPort = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
    const ownedByAnotherService = Object.entries(localServicePorts).some(([otherService, otherPort]) =>
      otherService !== service && otherPort === currentPort && otherPort !== port,
    );
    if (isLoopback && ownedByAnotherService && currentPort !== port) {
      url.port = String(port);
      env = setValue(env, key, url.toString().replace(/\/$/, ''));
      console.log(`[gateway:setup] Corrected ${key} to match ${service.toUpperCase()}_PORT=${port}; previous URL pointed at another configured service port.`);
    }
  } catch {
    console.warn(`[gateway:setup] WARNING: ${key} is not a valid absolute URL; review it in .env.`);
  }
}

for (const key of [
  'JWT_SECRET', 'GATEWAY_INTERNAL_SECRET', 'SERVICE_TOKEN_IDENTITY', 'SERVICE_TOKEN_CATALOG',
  'SERVICE_TOKEN_COMMERCE', 'SERVICE_TOKEN_AUCTION', 'SERVICE_TOKEN_FULFILLMENT',
  'SERVICE_TOKEN_NOTIFICATION', 'SERVICE_TOKEN_REPORTING', 'SERVICE_TOKEN_CHAT',
]) {
  const current = readValue(env, key);
  if (!current || /^(GENERATE_|CHANGE_ME|REPLACE_WITH|UNSAFE|PLEASE_CHANGE)/i.test(current) || current.length < 32) {
    env = setValue(env, key, crypto.randomBytes(48).toString('base64url'));
    console.log(`[gateway:setup] Generated ${key}; secret values are not printed.`);
  }
}

// Local demo and callback secrets are generated too. External provider
// credentials (PayOS, SendGrid, FCM) are deliberately never fabricated.
for (const key of [
  'SEED_ADMIN_PASSWORD', 'SEED_DEMO_PASSWORD',
  'COMMERCE_PAYMENT_CALLBACK_SECRET', 'PAYMENT_WEBHOOK_SECRET', 'INVOICE_SIGNING_SECRET',
]) {
  const current = readValue(env, key);
  if (!current || /^(GENERATE_|CHANGE_ME|REPLACE_WITH|UNSAFE|PLEASE_CHANGE)/i.test(current)) {
    env = setValue(env, key, crypto.randomBytes(32).toString('base64url'));
    console.log(`[gateway:setup] Generated ${key}; value stored only in .env.`);
  }
}
const deviceTokenKey = readValue(env, 'DEVICE_TOKEN_ENCRYPTION_KEY');
if (!deviceTokenKey || /^(GENERATE_|CHANGE_ME|REPLACE_WITH|UNSAFE|PLEASE_CHANGE)/i.test(deviceTokenKey)) {
  env = setValue(env, 'DEVICE_TOKEN_ENCRYPTION_KEY', crypto.randomBytes(32).toString('hex'));
  console.log('[gateway:setup] Generated DEVICE_TOKEN_ENCRYPTION_KEY; value stored only in .env.');
}

// Keep Docker's broker credentials and the host-process AMQP URL in sync.
// RABBITMQ_PASSWORD is the single source of truth; never print it.
let rabbitUser = readValue(env, 'RABBITMQ_USER') || 'nexus_app';
if (!readValue(env, 'RABBITMQ_USER')) env = setValue(env, 'RABBITMQ_USER', rabbitUser);
let rabbitPassword = readValue(env, 'RABBITMQ_PASSWORD');
if (!rabbitPassword || /^(GENERATE_|CHANGE_ME|REPLACE_WITH|UNSAFE|PLEASE_CHANGE)/i.test(rabbitPassword) || rabbitPassword.length < 24) {
  rabbitPassword = crypto.randomBytes(32).toString('hex');
  env = setValue(env, 'RABBITMQ_PASSWORD', rabbitPassword);
  console.log('[gateway:setup] Generated RABBITMQ_PASSWORD; secret values are not printed.');
}
try {
  const configuredBrokerUrl = readValue(env, 'RABBITMQ_URL') || 'amqp://localhost:5672';
  const brokerUrl = new URL(configuredBrokerUrl);
  if (!['amqp:', 'amqps:'].includes(brokerUrl.protocol)) {
    throw new Error('RABBITMQ_URL must use amqp:// or amqps://.');
  }
  brokerUrl.username = rabbitUser;
  brokerUrl.password = rabbitPassword;
  env = setValue(env, 'RABBITMQ_URL', brokerUrl.toString());
} catch (error) {
  console.error(`[gateway:setup] Invalid RABBITMQ_URL: ${error.message}`);
  process.exit(1);
}
// Commerce's FulfillmentInventoryClient still reads FULFILLMENT_API_TOKEN,
// while Fulfillment's internal guard validates SERVICE_TOKEN_COMMERCE.
// Keep the compatibility variable an exact alias so both processes use one credential.
const commerceServiceToken = readValue(env, 'SERVICE_TOKEN_COMMERCE');
if (!commerceServiceToken || commerceServiceToken.length < 32) {
  console.error('[gateway:setup] SERVICE_TOKEN_COMMERCE must be configured before synchronizing the Fulfillment credential.');
  process.exit(1);
}
const fulfillmentToken = readValue(env, 'FULFILLMENT_API_TOKEN');
if (fulfillmentToken !== commerceServiceToken) {
  env = setValue(env, 'FULFILLMENT_API_TOKEN', commerceServiceToken);
  console.log('[gateway:setup] Synchronized FULFILLMENT_API_TOKEN with SERVICE_TOKEN_COMMERCE; secret values are not printed.');
}

const currentEncryptionKey = readValue(env, 'DATA_ENCRYPTION_KEY');
let decodedEncryptionKey = Buffer.alloc(0);
try { decodedEncryptionKey = Buffer.from(currentEncryptionKey || '', 'base64'); } catch { /* invalid key handled below */ }
if (!currentEncryptionKey || currentEncryptionKey.startsWith('GENERATE_')) {
  env = setValue(env, 'DATA_ENCRYPTION_KEY', crypto.randomBytes(32).toString('base64'));
  console.log('[gateway:setup] Generated DATA_ENCRYPTION_KEY; secret values are not printed.');
} else if (decodedEncryptionKey.length !== 32) {
  console.error('[gateway:setup] DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte key. It was not overwritten.');
  process.exit(1);
}

commercePortNow = Number(readValue(env, 'COMMERCE_PORT') || 3103);
catalogPortNow = Number(readValue(env, 'CATALOG_PORT') || 3102);
if (commercePortNow === catalogPortNow) {
  console.warn(`[gateway:setup] WARNING: Catalog and Commerce are both configured for port ${catalogPortNow}. Resolve this collision in .env before starting.`);
}
fs.writeFileSync(envPath, env.endsWith('\n') ? env : `${env}\n`, 'utf8');
console.log('[gateway:setup] Completed. Root .env now contains Gateway ports and internal shared secrets.');
