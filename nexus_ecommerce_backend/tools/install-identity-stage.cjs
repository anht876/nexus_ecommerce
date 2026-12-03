#!/usr/bin/env node
/* Merge Stage 1 requirements into the existing Chặng 0 workspace without renaming any app/folder. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const packagePath = path.join(root, 'package.json');
if (!fs.existsSync(packagePath)) {
  console.error('[identity:install] package.json was not found. Run this script from the root of nexus-backend-manual.');
  process.exit(1);
}
const identityAppPath = path.join(root, 'apps', 'identity-service');
if (!fs.existsSync(identityAppPath)) {
  console.error('[identity:install] apps/identity-service was not found. Finish Chặng 0 first; this script does not rename or create replacement app folders.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
pkg.scripts ||= {};
const scripts = {
  'build:identity': 'nest build identity-service',
  'start:identity': 'nest start identity-service',
  'identity:setup': 'node tools/setup-identity.cjs',
  'identity:seed': 'node tools/seed-identity.cjs',
  'identity:verify': 'node tools/verify-identity.cjs',
  'identity:smoke': 'node tools/smoke-test-identity.cjs',
  'identity:reset': 'node tools/reset-identity-database.cjs',
  // Local-dev convenience: setup (DB/schema/seed/verification) is idempotently run before service start.
  'start:identity:dev': 'npm run identity:setup && nest start identity-service --watch',
};
for (const [name, command] of Object.entries(scripts)) pkg.scripts[name] = command;

const runtimeDependencies = {
  '@nestjs/config': '^4.0.2',
  '@nestjs/typeorm': '^11.0.0',
  '@nestjs/terminus': '^11.0.0',
  '@nestjs/jwt': '^11.0.0',
  '@nestjs/passport': '^11.0.5',
  '@nestjs/swagger': '^11.2.0',
  '@nestjs/schedule': '^6.0.0',
  typeorm: '^0.3.28',
  pg: '^8.16.3',
  dotenv: '^16.6.1',
  passport: '^0.7.0',
  'passport-jwt': '^4.0.1',
  bcryptjs: '^3.0.2',
  'class-validator': '^0.14.2',
  'class-transformer': '^0.5.1',
  'swagger-ui-express': '^5.0.1',
  helmet: '^8.1.0',
  amqplib: '^0.10.8',
};
const developmentDependencies = {
  '@types/passport-jwt': '^4.0.1',
  '@types/amqplib': '^0.10.7',
};
pkg.dependencies ||= {};
pkg.devDependencies ||= {};
const addedRuntime = [];
const addedDev = [];
for (const [name, version] of Object.entries(runtimeDependencies)) {
  if (!pkg.dependencies[name]) { pkg.dependencies[name] = version; addedRuntime.push(name); }
}
for (const [name, version] of Object.entries(developmentDependencies)) {
  if (!pkg.devDependencies[name]) { pkg.devDependencies[name] = version; addedDev.push(name); }
}
fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

function setEnvValue(content, key, value) {
  const re = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
  if (re.test(content)) return content.replace(re, `${key}=${value}`);
  const prefix = content.length && !content.endsWith('\n') ? '\n' : '';
  return content + prefix + `${key}=${value}\n`;
}
function getEnvValue(content, key) {
  const re = new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm');
  const match = content.match(re);
  return match ? match[1].trim().replace(/^['"]|['"]$/g, '') : undefined;
}
const templatePath = path.join(root, '.env.identity.example');
let envContent = fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8') : '';
if (!envContent.trim()) {
  if (fs.existsSync(templatePath)) envContent = fs.readFileSync(templatePath, 'utf8');
  else envContent = '';
}
const defaults = {
  IDENTITY_DATABASE_URL: 'postgresql://postgres:YOUR_PASSWORD@localhost:5432/nexus_manual_identity',
  JWT_SECRET: 'GENERATE_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS',
  JWT_ISSUER: 'nexus-identity-service',
  JWT_AUDIENCE: 'nexus-client',
  JWT_ACCESS_TOKEN_MINUTES: '60',
  REFRESH_TOKEN_DAYS: '7',
  PASSWORD_RESET_TOKEN_MINUTES: '30',
  DATA_ENCRYPTION_KEY: 'GENERATE_A_RANDOM_BASE64_KEY_32_BYTES',
  SEED_ADMIN_PASSWORD: 'ChangeMe123!',
  ALLOW_DEV_RESET_TOKEN: 'true',
  NODE_ENV: 'development',
  IDENTITY_PORT: '3101',
  CORS_ORIGIN: 'http://localhost:5173,http://localhost:3000',
  DB_LOGGING: 'false',
};
for (const [key, value] of Object.entries(defaults)) {
  if (getEnvValue(envContent, key) === undefined) envContent = setEnvValue(envContent, key, value);
}
let jwtSecret = getEnvValue(envContent, 'JWT_SECRET');
if (!jwtSecret || /^(GENERATE_|REPLACE_WITH|CHANGE_ME|UNSAFE|PLEASE_CHANGE)/i.test(jwtSecret) || jwtSecret.length < 32) {
  envContent = setEnvValue(envContent, 'JWT_SECRET', crypto.randomBytes(48).toString('base64url'));
}
let encryptionKey = getEnvValue(envContent, 'DATA_ENCRYPTION_KEY');
let decodedKey;
try { decodedKey = Buffer.from(encryptionKey || '', 'base64'); } catch { decodedKey = Buffer.alloc(0); }
if (!encryptionKey || encryptionKey.startsWith('GENERATE_')) {
  envContent = setEnvValue(envContent, 'DATA_ENCRYPTION_KEY', crypto.randomBytes(32).toString('base64'));
} else if (!decodedKey || decodedKey.length !== 32) {
  console.error('[identity:install] DATA_ENCRYPTION_KEY is present but does not decode to exactly 32 bytes. Correct it manually before setup; it was not overwritten to avoid invalidating encrypted data.');
  process.exit(1);
}
if (encryptionKey === 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=') {
  console.warn('[identity:install] DATA_ENCRYPTION_KEY is the public example key. Replace it with a random 32-byte key before storing real user data. Do not change it after encrypted identities have been stored.');
}
fs.writeFileSync(path.join(root, '.env'), envContent.endsWith('\n') ? envContent : envContent + '\n', 'utf8');

const gitignorePath = path.join(root, '.gitignore');
let gitignore = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
if (!/^\.env$/m.test(gitignore) && !/^\.env\*/m.test(gitignore)) {
  gitignore += (gitignore.length && !gitignore.endsWith('\n') ? '\n' : '') + '.env\n';
  fs.writeFileSync(gitignorePath, gitignore, 'utf8');
}

console.log('[identity:install] Merged Identity scripts/dependencies into the existing package.json.');
console.log(`[identity:install] Added runtime packages: ${addedRuntime.length ? addedRuntime.join(', ') : '(none; already present)'}`);
console.log(`[identity:install] Added dev packages: ${addedDev.length ? addedDev.join(', ') : '(none; already present)'}`);
console.log('[identity:install] Created/updated the root .env without overwriting existing values.');
console.log('\nNEXT: open root .env and set IDENTITY_DATABASE_URL password. Then run:');
console.log('  npm install');
console.log('  npm run identity:setup');
console.log('  npm run build:identity');
console.log('  npm run start:identity:dev');
