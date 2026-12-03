/**
 * Dependency-light regression runner for Nexus Gateway / Identity / Chat.
 * Exercises real TypeScript production implementations with isolated framework
 * shims. Does NOT replace Vitest, Nest build, PostgreSQL or end-to-end tests.
 * Requires the TypeScript compiler already declared in devDependencies.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Module } = require('node:module');

let ts;
try { ts = require('typescript'); }
catch { console.error('Install project devDependencies first: npm ci --include=dev'); process.exit(1); }

const ROOT = path.resolve(__dirname, '..');
const cache = new Map();
const decorator = () => () => undefined;
class HttpException extends Error {
  constructor(response, status) {
    super(typeof response === 'string' ? response : response.message || 'HTTP error');
    this.response = response;
    this.status = status;
  }
  getStatus() { return this.status; }
}
const makeException = (status) => class extends HttpException {
  constructor(response) { super(response, status); }
};
const exceptions = {
  BadRequestException: makeException(400),
  UnauthorizedException: makeException(401),
  ForbiddenException: makeException(403),
  NotFoundException: makeException(404),
  ConflictException: makeException(409),
  ServiceUnavailableException: makeException(503),
};
const noop = () => undefined;
const framework = new Proxy({
  ...exceptions,
  Logger: class { log() {} warn() {} error() {} debug() {} },
  HttpStatus: { OK: 200, CREATED: 201, NO_CONTENT: 204 },
  ConfigService: class {},
  DataSource: class {},
  JwtService: class {},
  ParseUUIDPipe: class { constructor() {} },
  QueryFailedError: class extends Error { constructor(_query, _parameters, driverError) { super('Query failed'); this.driverError = driverError; } },
}, { get(target, prop) { return Object.prototype.hasOwnProperty.call(target, prop) ? target[prop] : decorator; } });

function loadTs(file) {
  const target = path.resolve(ROOT, file);
  if (cache.has(target)) return cache.get(target).exports;
  const source = fs.readFileSync(target, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: target,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  cache.set(target, mod);
  const external = Module.createRequire(target);
  function localRequire(name) {
    if (name.startsWith('node:')) return require(name);
    if (name === '@nestjs/common' || name === '@nestjs/swagger' || name === '@nestjs/config' ||
        name === '@nestjs/jwt' || name === 'typeorm' || name === '@nestjs/core' ||
        name === 'class-validator' || name === 'class-transformer') return framework;
    if (name.startsWith('./') || name.startsWith('../')) {
      const resolved = path.resolve(path.dirname(target), name);
      if (fs.existsSync(resolved)) return external(resolved);
      const tsFile = resolved.replace(/\.js$/, '.ts');
      if (fs.existsSync(tsFile)) return loadTs(path.relative(ROOT, tsFile));
    }
    return external(name);
  }
  try {
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', transpiled.outputText);
    fn(localRequire, mod, mod.exports, target, path.dirname(target));
    return mod.exports;
  } catch (error) { cache.delete(target); throw error; }
}

const get = (file, exportName) => loadTs(file)[exportName];
const context = (headers) => {
  const request = { headers };
  return { switchToHttp: () => ({ getRequest: () => request }) };
};
const isCode = (code) => (error) => error && error.response?.code === code;
const config = (values) => ({ get: (key) => values[key] });

// Full parser pass catches syntax failures in all three services and their tests.
test('all 3 services: every TypeScript source parses and transpiles', () => {
  let total = 0;
  for (const service of ['api-gateway', 'identity-service', 'chat-service']) {
    const dir = path.join(ROOT, 'apps', service);
    function walk(current) {
      for (const item of fs.readdirSync(current, { withFileTypes: true })) {
        const file = path.join(current, item.name);
        if (item.isDirectory()) walk(file);
        else if (file.endsWith('.ts')) {
          total += 1;
          const source = fs.readFileSync(file, 'utf8');
          const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
          assert.equal(parsed.parseDiagnostics.length, 0, `TS syntax: ${file}`);
          const output = ts.transpileModule(source, { fileName: file, reportDiagnostics: true,
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
              experimentalDecorators: true, emitDecoratorMetadata: true } });
          assert.equal((output.diagnostics || []).filter((x) => x.category === ts.DiagnosticCategory.Error).length, 0, `TS transpile: ${file}`);
        }
      }
    }
    walk(dir);
  }
  assert.ok(total >= 100, `Expected >=100 TypeScript files, found ${total}`);
});

test('Gateway: Identity context is rejected without a bearer token or strong internal key', async () => {
  const Auth = get('apps/api-gateway/src/identity-authorizer.service.ts', 'IdentityAuthorizerService');
  const authorizer = new Auth({ getGatewayInternalSecret: () => 'secret'.repeat(8) });
  await assert.rejects(authorizer.getCurrentContextFromAuthorization('Basic X'), isCode('AUTH_TOKEN_REQUIRED'));
  await assert.rejects(authorizer.getCurrentContextFromAuthorization('Bearer abc def'), isCode('AUTH_TOKEN_REQUIRED'));
  const weak = new Auth({ getGatewayInternalSecret: () => 'short' });
  await assert.rejects(weak.getCurrentContextFromAuthorization('Bearer abc'), isCode('GATEWAY_AUTH_CONFIGURATION_INVALID'));
});

test('Gateway: Identity 401/403/503, malformed response and network outage fail closed', async () => {
  const Auth = get('apps/api-gateway/src/identity-authorizer.service.ts', 'IdentityAuthorizerService');
  const auth = new Auth({ getGatewayInternalSecret: () => 's'.repeat(40), getBaseUrl: () => 'http://127.0.0.1:3101', getTimeoutMs: () => 5000 });
  const originalFetch = global.fetch;
  try {
    for (const [status, expected] of [[401, 'AUTH_TOKEN_INVALID'], [403, 'GATEWAY_IDENTITY_AUTH_FAILED'], [500, 'IDENTITY_AUTHORIZATION_FAILED']]) {
      global.fetch = async () => ({ status, ok: false, json: async () => null });
      await assert.rejects(auth.getCurrentContextFromAuthorization('Bearer foo'), isCode(expected));
    }
    global.fetch = async () => ({ status: 200, ok: true, json: async () => ({ data: { id: 'x', roles: [] } }) });
    await assert.rejects(auth.getCurrentContextFromAuthorization('Bearer foo'), isCode('IDENTITY_CONTEXT_INVALID'));
    global.fetch = async () => { throw new Error('ECONNREFUSED'); };
    await assert.rejects(auth.getCurrentContextFromAuthorization('Bearer foo'), isCode('IDENTITY_AUTHORIZATION_UNAVAILABLE'));
  } finally { global.fetch = originalFetch; }
});

test('Gateway: real Authorization context forwards exact internal key and returns nested user', async () => {
  const Auth = get('apps/api-gateway/src/identity-authorizer.service.ts', 'IdentityAuthorizerService');
  const expected = { id: randomUUID(), sessionId: randomUUID(), roles: ['BUYER'], permissions: [] };
  const auth = new Auth({ getGatewayInternalSecret: () => 's'.repeat(40), getBaseUrl: () => 'http://127.0.0.1:3101', getTimeoutMs: () => 5000 });
  const previous = global.fetch;
  try {
    global.fetch = async (url, opts) => {
      assert.equal(url.pathname, '/api/v1/internal/auth/context');
      assert.equal(opts.headers['x-gateway-internal-key'], 's'.repeat(40));
      assert.equal(opts.headers['x-gateway-session-touch'], 'false');
      return { status: 200, ok: true, json: async () => ({ data: { user: expected } }) };
    };
    assert.deepEqual(await auth.getCurrentContextFromAuthorization('Bearer abc', 'offline-test', false), expected);
  } finally { global.fetch = previous; }
});

test('Gateway: policies cover every public Identity and Chat controller without duplicate patterns', () => {
  const policies = get('apps/api-gateway/src/gateway-routes.ts', 'GATEWAY_ROUTE_POLICIES');
  const unique = new Set(policies.map((p) => `${p.service}|${p.method}|${p.path.source}`));
  assert.equal(unique.size, policies.length);
  let checked = 0;
  for (const service of ['identity-service', 'chat-service']) {
    const dir = path.join(ROOT, 'apps', service, 'src');
    function walk(directory) {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (file.endsWith('.controller.ts')) {
          const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
          function deco(node, name) {
            return (ts.getDecorators(node) || []).find((d) => ts.isCallExpression(d.expression) && d.expression.expression.getText(ast) === name);
          }
          function pathOf(d) { return d?.expression.arguments[0] && ts.isStringLiteral(d.expression.arguments[0]) ? d.expression.arguments[0].text : ''; }
          for (const cls of ast.statements) {
            if (!ts.isClassDeclaration(cls) || !deco(cls, 'Controller')) continue;
            const prefix = pathOf(deco(cls, 'Controller'));
            for (const member of cls.members) {
              if (!ts.isMethodDeclaration(member)) continue;
              for (const method of ['Get', 'Post', 'Put', 'Patch', 'Delete']) {
                const d = deco(member, method);
                if (!d) continue;
                const route = '/' + [prefix, pathOf(d)].filter(Boolean).join('/');
                if (route.startsWith('/internal') || route.startsWith('/health')) continue;
                checked++;
                const candidate = route.replace(/:\w+/g, '00000000-0000-4000-8000-000000000001');
                const upstream = service === 'chat-service' ? 'chat' : 'identity';
                assert.ok(policies.some((p) => p.service === upstream && p.method === method.toUpperCase() && p.path.test(candidate)), `${upstream} ${method} ${route} lacks Gateway policy`);
                if (upstream === 'chat') {
                  assert.ok(policies.some((p) => p.service === 'chat' && p.method === method.toUpperCase() && p.path.test(candidate) && !p.anonymous && p.roles?.includes('BUYER') && p.roles?.includes('SELLER')), `Chat must require Buyer/Seller: ${route}`);
                }
              }
            }
          }
        }
      }
    }
    walk(dir);
  }
  assert.ok(checked >= 55, `Unexpectedly few public controllers: ${checked}`);
});

test('Gateway: trust boundary rejects unknown internal callers and unauthorized targets', async () => {
  const Svc = get('apps/api-gateway/src/api-gateway.service.ts', 'ApiGatewayService');
  const gateway = new Svc({ getServiceToServiceToken: () => 's'.repeat(40) }, { getCurrentContext: async () => ({}) });
  gateway.forward = async (...args) => { gateway.lastForward = args; };
  const response = { setHeader: () => undefined };
  const request = (url, headers) => ({ originalUrl: url, headers, method: 'GET' });
  const path = '/internal/v1/identity/internal/service-auth/users/00000000-0000-4000-8000-000000000001/chat-profile';
  await assert.rejects(gateway.proxyInternal(request(path, { 'x-calling-service': 'chat', 'x-service-token': 'bad' }), response), isCode('SERVICE_TO_SERVICE_TOKEN_INVALID'));
  await gateway.proxyInternal(request(path, { 'x-calling-service': 'chat', 'x-service-token': 's'.repeat(40) }), response);
  assert.equal(gateway.lastForward[2], 'identity');
  await assert.rejects(gateway.proxyInternal(request('/internal/v1/identity/admin/users', { 'x-calling-service': 'chat', 'x-service-token': 's'.repeat(40) }), response), isCode('INTERNAL_CALL_NOT_ALLOWED'));
});

test('Identity: Gateway chat caller guard restricts service identity', () => {
  const Guard = get('apps/identity-service/src/common/gateway-internal-chat.controller.ts', 'GatewayChatCallerGuard');
  const guard = new Guard();
  assert.equal(guard.canActivate(context({ 'x-authenticated-service': 'chat' })), true);
  assert.throws(() => guard.canActivate(context({ 'x-authenticated-service': 'catalog' })), isCode('INTERNAL_SERVICE_CALLER_FORBIDDEN'));
});

test('Identity: internal chat profile never leaks email or password and masks deleted accounts', async () => {
  const Controller = get('apps/identity-service/src/common/gateway-internal-chat.controller.ts', 'GatewayInternalChatController');
  const id = randomUUID();
  let current = [{ id, fullName: 'Test', status: 'ACTIVE', deletedAt: null, roles: ['BUYER'], email: 'private@example.test', passwordHash: 'secret' }];
  const controller = new Controller({ query: async (_sql, params) => { assert.deepEqual(params, [id]); return current; } });
  assert.deepEqual(await controller.getChatProfile(id), { id, fullName: 'Test', status: 'ACTIVE', roles: ['BUYER'] });
  current = [{ ...current[0], deletedAt: new Date() }];
  assert.deepEqual(await controller.getChatProfile(id), { id, fullName: '', status: 'DELETED', roles: [] });
  current = [];
  assert.deepEqual(await controller.getChatProfile(id), { id, fullName: '', status: 'DELETED', roles: [] });
});

test('Chat: JWT rejects raw/non-bearer headers, invalid claims and invalid signatures', async () => {
  const Guard = get('apps/chat-service/src/auth/jwt-auth.guard.ts', 'JwtAuthGuard');
  const claims = { sub: randomUUID(), sid: randomUUID(), roles: ['BUYER'], permissions: [] };
  let verificationCalls = 0;
  const guard = new Guard({ verifyAsync: async () => { verificationCalls++; return claims; } });
  for (const header of ['raw-token', 'Basic abc', 'Bearer ', 'Bearer token extra']) {
    await assert.rejects(guard.canActivate(context({ authorization: header })), isCode('AUTH_TOKEN_REQUIRED'));
  }
  assert.equal(verificationCalls, 0);
  const good = context({ authorization: 'Bearer abc' });
  await assert.equal(await guard.canActivate(good), true);
  assert.equal(good.switchToHttp().getRequest().user.id, claims.sub);
  const bad = new Guard({ verifyAsync: async () => { throw new Error('signature'); } });
  await assert.rejects(bad.canActivate(context({ authorization: 'Bearer abc' })), isCode('AUTH_TOKEN_INVALID'));
});

test('Chat: private attachment storage accepts valid files, rejects malformed media and traversal', async () => {
  const Storage = get('apps/chat-service/src/chat/chat-attachment.storage.ts', 'ChatAttachmentStorage');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-chat-audit-'));
  const storage = new Storage(config({ CHAT_ATTACHMENT_STORAGE_DIR: directory }));
  try {
    const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    const records = await storage.store([{ originalname: 'sample.png', mimetype: 'image/png', size: png.length, buffer: png }]);
    assert.equal(records.length, 1);
    assert.equal(records[0].mimeType, 'image/png');
    assert.deepEqual(await storage.read(records[0].storageKey), png);
    await assert.rejects(storage.store([{ originalname: 'evil.jpg', mimetype: 'image/jpeg', size: png.length, buffer: png }]), isCode('CHAT_ATTACHMENT_TYPE_NOT_ALLOWED'));
    await assert.rejects(storage.store([]), isCode('CHAT_ATTACHMENT_COUNT_INVALID'));
    await assert.rejects(storage.read('../secrets.txt'), isCode('CHAT_ATTACHMENT_NOT_FOUND'));
    await storage.remove(records);
    await assert.rejects(storage.read(records[0].storageKey), isCode('CHAT_ATTACHMENT_NOT_FOUND'));
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('Gateway: realtime cannot publish outside caller namespace or without audience', () => {
  const Realtime = get('apps/api-gateway/src/gateway-realtime.service.ts', 'GatewayRealtimeService');
  const server = new Realtime({});
  assert.throws(() => server.publishFromService('chat', { type: 'identity.session.revoked', data: {}, audience: { broadcast: true } }), isCode('REALTIME_EVENT_NAMESPACE_FORBIDDEN'));
  assert.throws(() => server.publishFromService('chat', { type: 'chat.message.created', data: {}, audience: {} }), isCode('REALTIME_EVENT_INVALID'));
  const ok = server.publishFromService('chat', { type: 'chat.message.created', data: { id: randomUUID() }, audience: { userIds: [randomUUID()] } });
  assert.equal(ok.accepted, true);
  assert.equal(ok.matchedConnections, 0);
});

test('Identity: Gateway internal secret guard denies missing/wrong key and accepts configured key', () => {
  const Guard = get('apps/identity-service/src/common/gateway-internal.controller.ts', 'GatewayInternalKeyGuard');
  const secret = 'g'.repeat(40);
  const guard = new Guard(config({ GATEWAY_INTERNAL_SECRET: secret }));
  assert.throws(() => guard.canActivate(context({})), isCode('GATEWAY_INTERNAL_AUTH_FAILED'));
  assert.throws(() => guard.canActivate(context({ 'x-gateway-internal-key': 's'.repeat(40) })), isCode('GATEWAY_INTERNAL_AUTH_FAILED'));
  assert.equal(guard.canActivate(context({ 'x-gateway-internal-key': secret })), true);
  assert.throws(() => new Guard(config({ GATEWAY_INTERNAL_SECRET: 'short' })).canActivate(context({ 'x-gateway-internal-key': 'short' })), isCode('GATEWAY_INTERNAL_AUTH_NOT_CONFIGURED'));
});

test('Identity: JWT verification checks active session and does not refresh it during WebSocket revalidation', async () => {
  const Guard = get('apps/identity-service/src/common/jwt-auth.guard.ts', 'JwtAuthGuard');
  const sub = randomUUID(), sid = randomUUID();
  let sessionRow = { id: sub, email: 'buyer@example.test', full_name: 'Buyer', active_mode: 'BUYER' };
  let dbOutage = false;
  let sessionTouches = 0;
  const getRawMany = (cls) => cls.name === 'RoleEntity' ? [{ code: 'BUYER' }] : [{ code: 'PROFILE.VIEW' }];
  const db = {
    getRepository: (entity) => ({
      findOne: async () => ({ configValue: '30' }),
      createQueryBuilder: () => {
        const qb = {
          innerJoin: () => qb, select: () => qb, addSelect: () => qb,
          where: () => qb, andWhere: () => qb, distinct: () => qb,
          orderBy: () => qb, update: () => qb, set: () => qb,
          getRawOne: async () => {
            if (dbOutage) throw new Error('DB unavailable');
            return sessionRow;
          },
          getRawMany: async () => getRawMany(entity),
          execute: async () => { sessionTouches++; return {}; },
        };
        return qb;
      },
    }),
  };
  const guard = new Guard({ verifyAsync: async () => ({ sub, sid }) }, db);
  const request = context({ authorization: 'Bearer xyz', 'x-gateway-session-touch': 'false' });
  assert.equal(await guard.canActivate(request), true);
  const user = request.switchToHttp().getRequest().user;
  assert.deepEqual(user.roles, ['BUYER']);
  assert.deepEqual(user.permissions, ['PROFILE.VIEW']);
  assert.equal(user.sessionId, sid);
  assert.equal(sessionTouches, 0, 'Socket revalidation must not extend idle session');
  await guard.canActivate(context({ authorization: 'Bearer xyz' }));
  assert.equal(sessionTouches, 1);
  sessionRow = null;
  await assert.rejects(guard.canActivate(context({ authorization: 'Bearer xyz' })), isCode('AUTH_TOKEN_INVALID'));
  dbOutage = true;
  await assert.rejects(guard.canActivate(context({ authorization: 'Bearer xyz' })), isCode('IDENTITY_AUTHORIZATION_UNAVAILABLE'));
});

test('Gateway: Chat routes require allowed roles and refuse undefined policy', async () => {
  const Svc = get('apps/api-gateway/src/api-gateway.service.ts', 'ApiGatewayService');
  const response = { setHeader: () => undefined };
  let contextValue = { id: randomUUID(), roles: ['ADMIN'], permissions: [], sessionId: randomUUID() };
  const auth = { getCurrentContext: async () => contextValue };
  const gateway = new Svc({}, auth);
  const forwarded = [];
  gateway.forward = async (...args) => { forwarded.push(args); };
  const request = (url, method = 'GET') => ({ originalUrl: url, method, headers: { authorization: 'Bearer ok' } });
  await assert.rejects(gateway.proxyExternal(request('/api/v1/chat/conversations'), response), isCode('INSUFFICIENT_ROLE'));
  assert.equal(forwarded.length, 0);
  contextValue = { ...contextValue, roles: ['BUYER'] };
  await gateway.proxyExternal(request('/api/v1/chat/conversations'), response);
  assert.equal(forwarded[0][2], 'chat');
  assert.equal(forwarded[0][3], '/conversations');
  await assert.rejects(gateway.proxyExternal(request('/api/v1/chat/conversations/abc/unimplemented'), response), isCode('GATEWAY_POLICY_NOT_CONFIGURED'));
  assert.equal(forwarded.length, 1);
});

test('Chat: calls stay locked until each participant has more than 10 non-recalled messages', async () => {
  const Svc = get('apps/chat-service/src/chat/chat-call.service.ts', 'ChatCallService');
  const buyerId = randomUUID(), sellerId = randomUUID(), conversationId = randomUUID();
  const buyer = { id: buyerId, roles: ['BUYER'] };
  let buyerCount = 10, sellerCount = 11, inserted = 0;
  const conversation = { id: conversationId, buyer_id: buyerId, seller_id: sellerId, status: 'OPEN' };
  const calls = [];
  const db = {
    transaction: async (callback) => callback({ query: async (sql, params) => {
      if (sql.includes('FROM chat_conversations')) return [conversation];
      if (sql.includes('FROM chat_blocks')) return [];
      if (sql.includes('FROM chat_calls')) return [];
      if (sql.includes('FROM chat_messages')) return [
        { sender_id: buyerId, message_count: buyerCount },
        { sender_id: sellerId, message_count: sellerCount },
      ];
      if (sql.includes('INSERT INTO chat_calls')) {
        inserted++;
        const now = new Date();
        return [{ id: params[0], conversation_id: conversationId, caller_id: buyerId,
          callee_id: sellerId, status: 'RINGING', expires_at: new Date(now.getTime() + 60000),
          answered_at: null, ended_at: null, created_at: now }];
      }
      throw new Error(`Unexpected call query: ${sql}`);
    } }),
  };
  const callsService = new Svc(db, { publish: async (...args) => { calls.push(args); } }, { get: () => undefined });
  await assert.rejects(callsService.createCall(buyer, conversationId), isCode('CHAT_CALL_MESSAGE_THRESHOLD_NOT_MET'));
  assert.equal(inserted, 0);
  buyerCount = 11; sellerCount = 10;
  await assert.rejects(callsService.createCall(buyer, conversationId), isCode('CHAT_CALL_MESSAGE_THRESHOLD_NOT_MET'));
  assert.equal(inserted, 0);
  sellerCount = 11;
  const created = await callsService.createCall(buyer, conversationId);
  assert.equal(created.status, 'RINGING');
  assert.equal(created.peerId, sellerId);
  assert.equal(inserted, 1);
  assert.equal(calls[0][0], 'chat.call.incoming');
});

test('Gateway: real HTTP multipart proxy streams bytes and strips spoofed internal identity headers', async () => {
  const http = require('node:http');
  const Svc = get('apps/api-gateway/src/api-gateway.service.ts', 'ApiGatewayService');
  const identity = { id: randomUUID(), roles: ['BUYER'], permissions: [], sessionId: randomUUID() };
  let upstreamReceived = null;
  const upstream = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    upstreamReceived = { url: request.url, headers: request.headers, body: Buffer.concat(chunks) };
    response.writeHead(201, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true }));
  });
  const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  const close = (server) => new Promise((resolve) => server.close(resolve));
  let gatewayServer;
  try {
    const upstreamPort = await listen(upstream);
    const gateway = new Svc({
      getBaseUrl: () => `http://127.0.0.1:${upstreamPort}`,
      getUpstreamPrefix: () => '/api/v1',
      getTimeoutMs: () => 4000,
      getMaxBodyBytes: () => 1024 * 1024,
    }, { getCurrentContext: async () => identity });
    gatewayServer = http.createServer(async (request, response) => {
      request.originalUrl = request.url;
      response.status = (code) => { response.statusCode = code; return response; };
      response.json = (body) => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(body)); };
      try { await gateway.proxyExternal(request, response); }
      catch (error) { response.status(error.status || 500).json({ code: error.response?.code }); }
    });
    const gatewayPort = await listen(gatewayServer);
    const boundary = 'unitBoundary' + randomUUID().replace(/-/g, '');
    const multipart = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\nhello\r\n--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="sample.txt"\r\nContent-Type: text/plain\r\n\r\nhello attachment\r\n--${boundary}--\r\n`, 'utf8');
    const result = await fetch(`http://127.0.0.1:${gatewayPort}/api/v1/chat/conversations/${randomUUID()}/messages/attachments?src=test`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer valid', 'content-type': `multipart/form-data; boundary=${boundary}`,
        'x-nexus-user-id': 'forged-user', 'x-authenticated-service': 'forged-caller',
        'x-service-token': 'forged-service-token',
      },
      body: multipart,
    });
    assert.equal(result.status, 201);
    assert.deepEqual(await result.json(), { ok: true });
    assert.ok(upstreamReceived.url.includes('/api/v1/conversations/'));
    assert.ok(upstreamReceived.url.includes('/messages/attachments?src=test'));
    assert.deepEqual(upstreamReceived.body, multipart);
    assert.equal(upstreamReceived.headers['x-nexus-user-id'], identity.id);
    assert.equal(upstreamReceived.headers['x-authenticated-service'], undefined);
    assert.equal(upstreamReceived.headers['x-service-token'], undefined);
    assert.equal(upstreamReceived.headers['x-gateway-service'], 'nexus-api-gateway');
    assert.equal(upstreamReceived.headers['content-type'], `multipart/form-data; boundary=${boundary}`);
  } finally {
    if (gatewayServer?.listening) await close(gatewayServer);
    if (upstream.listening) await close(upstream);
  }
});

test('Gateway: seller export download is seller-only, catalogued and ingestion remains private', () => {
  const policies = get('apps/api-gateway/src/gateway-routes.ts', 'GATEWAY_ROUTE_POLICIES');
  const routeCatalog = get('apps/api-gateway/src/gateway-openapi.ts', 'getGatewayRouteCatalog')();
  const privateDownload = policies.find((item) => item.service === 'reporting' && item.method === 'GET' && item.path.test('/seller/reports/exports/abc/download'));
  assert.deepEqual(privateDownload.roles, ['SELLER']);
  assert.equal(privateDownload.anonymous, undefined);
  assert.ok(routeCatalog.some((item) => item.method === 'GET' && item.path === '/api/v1/seller/reports/exports/{id}/download' && item.upstreamSourceStatus === 'implemented'));
  assert.ok(!policies.some((item) => item.service === 'reporting' && item.path.test('/reports/consumer/rebuild')));
  assert.ok(!policies.some((item) => item.service === 'reporting' && item.path.test('/reports/events/ingest')));
  assert.equal(policies.filter((item) => item.service === 'commerce' && item.method === 'GET' && item.path.test('/payments/1234')).length, 1);
});

test('Gateway: every public upstream controller operation resolves to its actual owning service', () => {
  const Svc = get('apps/api-gateway/src/api-gateway.service.ts', 'ApiGatewayService');
  const gateway = new Svc({}, {});
  const services = ['identity', 'catalog', 'commerce', 'auction', 'fulfillment', 'notification', 'reporting', 'chat'];
  let verified = 0;
  function names(d, name, ast) {
    if (!d) return [];
    const arg = d.expression.arguments[0];
    if (!arg) return [''];
    if (ts.isStringLiteral(arg)) return [arg.text];
    if (ts.isArrayLiteralExpression(arg)) return arg.elements.map((e) => e.text);
    throw new Error(`Unexpected dynamic ${name} route in ${ast.fileName}`);
  }
  function dec(node, name, ast) {
    return (ts.getDecorators(node) || []).find((value) => ts.isCallExpression(value.expression) && value.expression.expression.getText(ast) === name);
  }
  function inspect(dir, service) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const filename = path.join(dir, entry.name);
      if (entry.isDirectory()) { inspect(filename, service); continue; }
      if (!filename.endsWith('.controller.ts')) continue;
      const ast = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
      for (const cls of ast.statements) {
        if (!ts.isClassDeclaration(cls)) continue;
        const ctrl = dec(cls, 'Controller', ast);
        if (!ctrl) continue;
        for (const member of cls.members) {
          if (!ts.isMethodDeclaration(member)) continue;
          for (const name of ['Get', 'Post', 'Put', 'Patch', 'Delete']) {
            const endpoint = dec(member, name, ast);
            if (!endpoint) continue;
            for (const prefix of names(ctrl, 'Controller', ast)) for (const suffix of names(endpoint, name, ast)) {
              const route = '/' + [prefix, suffix].filter(Boolean).join('/');
              if (route === '/' || route.startsWith('/internal/') || route.startsWith('/health/') || route === '/metrics' || route.startsWith('/reports/consumer/') || route.startsWith('/reports/events/')) continue;
              const sampled = route.replace(/:\w+/g, '00000000-0000-4000-8000-000000000001');
              const canonical = service === 'chat' ? '/api/v1/chat' + sampled : '/api/v1' + sampled;
              const resolved = gateway.resolveExternalRoute(canonical, name.toUpperCase());
              assert.equal(resolved.service, service, `Gateway misrouted ${name} ${canonical} (${filename}) to ${resolved.service}`);
              assert.equal(resolved.logicalPath, sampled);
              verified++;
            }
          }
        }
      }
    }
  }
  for (const service of services) inspect(path.join(ROOT, 'apps', `${service}-service`, 'src'), service);
  assert.equal(verified, 188, `Expected 188 live business operations, got ${verified}`);
});
