const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

function sandbox() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-env-test-'));
  fs.mkdirSync(path.join(temp, 'tools'));
  fs.copyFileSync(path.join(root, 'tools/setup-gateway.cjs'), path.join(temp, 'tools/setup-gateway.cjs'));
  for (const name of ['.env.identity.example', '.env.commerce.example', '.env.gateway.example', '.env.rabbitmq.example', '.env.all.example']) {
    fs.copyFileSync(path.join(root, name), path.join(temp, name));
  }
  return temp;
}
function setup(directory) {
  const result = spawnSync(process.execPath, [path.join(directory, 'tools/setup-gateway.cjs')], {
    cwd: directory, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  return fs.readFileSync(path.join(directory, '.env'), 'utf8');
}
function get(text, key) {
  return new RegExp(`^${key}=(.*)$`, 'm').exec(text)?.[1];
}

test('creates local env, preserves explicit passwords, generates non-provider secrets once', () => {
  const dir = sandbox();
  try {
    const plainPassword = 'custom@p:ass#word!';
    fs.writeFileSync(path.join(dir, '.env'), `LOCAL_POSTGRES_PASSWORD="${plainPassword}"\nIDENTITY_DATABASE_URL=postgresql://dbowner:real_credential@db.internal:7432/preconfigured_identity\n`);
    const first = setup(dir);
    assert.equal(get(first, 'IDENTITY_DATABASE_URL'), 'postgresql://dbowner:real_credential@db.internal:7432/preconfigured_identity');
    for (const key of ['CATALOG', 'COMMERCE', 'AUCTION', 'FULFILLMENT', 'NOTIFICATION', 'REPORTING', 'CHAT']) {
      const url = new URL(get(first, `${key}_DATABASE_URL`));
      assert.equal(decodeURIComponent(url.password), plainPassword);
    }
    for (const key of ['JWT_SECRET', 'GATEWAY_INTERNAL_SECRET', 'SEED_ADMIN_PASSWORD', 'SEED_DEMO_PASSWORD',
      'COMMERCE_PAYMENT_CALLBACK_SECRET', 'PAYMENT_WEBHOOK_SECRET', 'INVOICE_SIGNING_SECRET']) {
      assert.ok(get(first, key)?.length >= 32, `${key} not initialized`);
    }
    assert.match(get(first, 'DEVICE_TOKEN_ENCRYPTION_KEY'), /^[0-9a-f]{64}$/);
    assert.ok(get(first, 'RABBITMQ_URL').includes(encodeURIComponent(get(first, 'RABBITMQ_PASSWORD'))));
    assert.equal(get(first, 'SENDGRID_API_KEY'), 'REPLACE_WITH_SENDGRID_API_KEY');
    assert.equal(setup(dir), first, 'Repeated setup must not rotate secrets, modify configured URLs or grow .env');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('does not invent a PostgreSQL password when none is supplied', () => {
  const dir = sandbox();
  try {
    const text = setup(dir);
    assert.match(get(text, 'IDENTITY_DATABASE_URL'), /YOUR_POSTGRES_PASSWORD/);
    assert.equal(get(text, 'LOCAL_POSTGRES_PASSWORD'), 'SET_YOUR_LOCAL_POSTGRES_PASSWORD');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
