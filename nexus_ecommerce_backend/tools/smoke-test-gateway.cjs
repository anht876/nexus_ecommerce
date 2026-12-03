#!/usr/bin/env node
/* Verifies that the Gateway is running, its Swagger includes proxy routes, and upstream probes respond. */
const baseUrl = String(process.env.GATEWAY_SMOKE_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const timeoutMs = Number(process.env.GATEWAY_SMOKE_TIMEOUT_MS || 5000);
let failed = false;

async function readJson(path) {
  const url = `${baseUrl}${path}`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
    const body = await response.json().catch(() => null);
    const ok = response.ok && body !== null;
    console.log(`${ok ? 'PASS' : 'FAIL'} HTTP ${response.status} ${path}`);
    if (!ok) failed = true;
    return { ok, status: response.status, body };
  } catch (error) {
    console.log(`FAIL ${path} (${error instanceof Error ? error.message : 'request failed'})`);
    failed = true;
    return { ok: false, status: 0, body: null };
  }
}

async function main() {
  await readJson('/api/v1/health/live');
  await readJson('/api/v1/health/ready');

  const docs = await readJson('/api/docs-json');
  if (docs.ok) {
    const paths = docs.body?.paths || {};
    const schemes = docs.body?.components?.securitySchemes || {};
    const bearerScheme = schemes.bearer;
    const bearerSchemeOk = bearerScheme?.type === 'http' && bearerScheme?.scheme === 'bearer';
    console.log(`${bearerSchemeOk ? 'PASS' : 'FAIL'} Swagger bearer security scheme (components.securitySchemes.bearer)`);
    if (!bearerSchemeOk) failed = true;

    const meOperation = paths['/api/v1/me']?.get;
    const meSecurity = Array.isArray(meOperation?.security) ? meOperation.security : [];
    const meRequiresBearer = meSecurity.some((item) => Object.prototype.hasOwnProperty.call(item, 'bearer'));
    console.log(`${meRequiresBearer ? 'PASS' : 'FAIL'} Swagger GET /api/v1/me references the bearer scheme`);
    if (!meRequiresBearer) failed = true;

    const loginSecurity = paths['/api/v1/auth/login']?.post?.security;
    const loginRemainsPublic = Array.isArray(loginSecurity) && loginSecurity.length === 0;
    console.log(`${loginRemainsPublic ? 'PASS' : 'FAIL'} Swagger POST /api/v1/auth/login remains public`);
    if (!loginRemainsPublic) failed = true;

    const aliasPathsHidden =
      !Object.prototype.hasOwnProperty.call(paths, '/api/v1/identity/auth/login') &&
      !Object.prototype.hasOwnProperty.call(paths, '/api/v1/identity/me') &&
      !Object.prototype.hasOwnProperty.call(paths, '/api/v1/catalog/products') &&
      !Object.prototype.hasOwnProperty.call(paths, '/api/v1/commerce/cart');
    console.log(`${aliasPathsHidden ? 'PASS' : 'FAIL'} Swagger hides duplicate service aliases while preserving canonical public paths`);
    if (!aliasPathsHidden) failed = true;

    const requiredPaths = [
      ['/api/v1/auth/login', 'post'],
      ['/api/v1/me', 'get'],
      ['/api/v1/cart', 'get'],
      ['/api/v1/health', 'get'],
      ['/api/v1/auctions', 'get'],
      ['/api/v1/auctions', 'post'],
      ['/api/v1/auctions/{id}', 'get'],
      ['/api/v1/auctions/{id}', 'put'],
      ['/api/v1/auctions/{id}/bids', 'get'],
      ['/api/v1/auctions/{id}/bids', 'post'],
      ['/api/v1/auctions/{id}/cancel', 'post'],
      ['/api/v1/auctions/{id}/admin-cancel', 'post'],
      ['/api/v1/auctions/{id}/invitations', 'post'],
      ['/api/v1/auctions/{id}/invitations/{id2}/remove', 'post'],
      ['/api/v1/products', 'get'],
      ['/api/v1/products/{id}/images/upload', 'post'],
      ['/api/v1/products/{id}/images/{id2}', 'patch'],
      ['/api/v1/products/{id}/skus/{id2}', 'patch'],
      ['/api/v1/chat/conversations', 'get'],
      ['/api/v1/chat/conversations', 'post'],
      ['/api/v1/chat/conversations/unread-count', 'get'],
      ['/api/v1/chat/conversations/{id}', 'get'],
      ['/api/v1/chat/conversations/{id}/messages', 'get'],
      ['/api/v1/chat/conversations/{id}/read', 'post'],
      ['/api/v1/chat/conversations/{id}/archive', 'post'],
      ['/api/v1/chat/conversations/{id}/archive', 'delete'],
      ['/api/v1/chat/conversations/{id}/close', 'post'],
      ['/api/v1/chat/conversations/{id}/reopen', 'post'],
      ['/api/v1/chat/conversations/{id}/block', 'post'],
      ['/api/v1/chat/conversations/{id}/block', 'delete'],
      ['/api/v1/chat/conversations/{id}/messages', 'post'],
      ['/api/v1/chat/conversations/{id}/presence', 'get'],
      ['/api/v1/chat/conversations/{id}/messages/attachments', 'post'],
      ['/api/v1/chat/conversations/{id}/messages/{id2}/attachments/{id3}', 'get'],
      ['/api/v1/chat/conversations/{id}/products', 'post'],
      ['/api/v1/chat/conversations/{id}/calls/ice-servers', 'get'],
      ['/api/v1/chat/conversations/{id}/calls', 'post'],
      ['/api/v1/chat/conversations/{id}/calls/{id2}', 'get'],
      ['/api/v1/chat/conversations/{id}/calls/{id2}/signal', 'post'],
      ['/api/v1/chat/conversations/{id}/messages/{id2}', 'patch'],
      ['/api/v1/chat/conversations/{id}/messages/{id2}', 'delete'],
      ['/api/v1/notifications', 'get'],
      ['/api/v1/notifications/unread-count', 'get'],
      ['/api/v1/notifications/{id}/read', 'post'],
      ['/api/v1/notifications/read-all', 'post'],
      ['/api/v1/webhooks/sendgrid', 'post'],
      ['/api/v1/broker/health', 'get'],
      ['/api/v1/broker/metrics', 'get'],
      ['/api/v1/promotions', 'get'],
      ['/api/v1/orders/{id}/payment-intents', 'post'],
      ['/api/v1/seller/orders', 'get'],
      ['/api/v1/invoices/{id}/download', 'get'],
      ['/api/v1/admin/inventory/adjustments', 'post'],
      ['/api/v1/inventory/balances', 'get'],
      ['/api/v1/inventory/skus/{id}', 'get'],
      ['/api/v1/inventory/movements', 'get'],
      ['/api/v1/reports/kpis', 'get'],
      ['/api/v1/reports/exports', 'post'],
      ['/api/v1/seller/reports/summary', 'get'],
      ['/api/v1/admin/roles', 'get'],
      ['/api/v1/admin/reports/overview', 'get'],
      ['/api/v1/checkout/{id}/cancel', 'post'],
      ['/api/v1/payments/webhooks/{provider}', 'post'],
      ['/api/v1/reports/exports/{id}/download', 'get'],
      ['/api/v1/_gateway/routes', 'get'],
      ['/api/v1/_gateway/upstreams', 'get'],
    ];
    for (const [path, method] of requiredPaths) {
      const exists = Boolean(paths[path]?.[method]);
      console.log(`${exists ? 'PASS' : 'FAIL'} Swagger operation ${method.toUpperCase()} ${path}`);
      if (!exists) failed = true;
    }

    const auctionBidParams = paths['/api/v1/auctions/{id}/bids']?.post?.parameters || [];
    const auctionBidIdempotency = auctionBidParams.some((parameter) =>
      parameter.name === 'Idempotency-Key' && parameter.in === 'header' && parameter.required === true,
    );
    console.log(`${auctionBidIdempotency ? 'PASS' : 'FAIL'} Swagger auction bid requires Idempotency-Key`);
    if (!auctionBidIdempotency) failed = true;

    const usersParams = paths['/api/v1/admin/users']?.get?.parameters || [];
    const usersParamByName = new Map(usersParams.map((parameter) => [parameter.name, parameter]));
    const userSearchDocsOk = usersParamByName.has('search') && usersParamByName.has('query') && usersParamByName.has('page') &&
      usersParamByName.get('limit')?.deprecated !== true && usersParamByName.get('limit')?.schema?.default === 10 &&
      usersParamByName.get('limit')?.schema?.minimum === 1 && usersParamByName.get('limit')?.schema?.maximum === 100;
    console.log(`${userSearchDocsOk ? 'PASS' : 'FAIL'} Swagger GET /api/v1/admin/users documents search/query and client-controlled limit (1–100, default 10)`);

    const catalogRoutesOk = Boolean(paths['/api/v1/products']?.get && paths['/api/v1/categories']?.get && paths['/api/v1/skus/verify']?.post && paths['/api/v1/products/{id}/images/{id2}']?.patch && paths['/api/v1/products/{id}/skus/{id2}']?.patch);
    console.log(`${catalogRoutesOk ? 'PASS' : 'FAIL'} Swagger includes implemented Catalog product/category/SKU and image/SKU update endpoints`);
    if (!catalogRoutesOk) failed = true;
    const uploadSchema = paths['/api/v1/products/{id}/images/upload']?.post?.requestBody?.content?.['multipart/form-data']?.schema;
    const uploadContractOk = uploadSchema?.properties?.file?.type === 'string' && uploadSchema?.properties?.file?.format === 'binary' && uploadSchema?.required?.includes('file');
    console.log(`${uploadContractOk ? 'PASS' : 'FAIL'} Swagger product image upload uses multipart/form-data with required binary file field`);
    if (!uploadContractOk) failed = true;
    const chatOperations = [
      paths['/api/v1/chat/conversations']?.get,
      paths['/api/v1/chat/conversations']?.post,
      paths['/api/v1/chat/conversations/unread-count']?.get,
      paths['/api/v1/chat/conversations/{id}/messages']?.get,
      paths['/api/v1/chat/conversations/{id}/messages']?.post,
    ];
    const chatRolesRestricted = chatOperations.every((operation) =>
      Array.isArray(operation?.['x-nexus-integration']?.requiredRoles) &&
      ['BUYER', 'SELLER'].every((role) => operation['x-nexus-integration'].requiredRoles.includes(role)),
    );
    const chatOperationsImplemented = chatOperations.every((operation) =>
      operation?.['x-nexus-integration']?.sourceStatus === 'implemented',
    );
    const extendedChatOperations = [
      paths['/api/v1/chat/conversations/{id}/presence']?.get,
      paths['/api/v1/chat/conversations/{id}/messages/attachments']?.post,
      paths['/api/v1/chat/conversations/{id}/messages/{id2}/attachments/{id3}']?.get,
      paths['/api/v1/chat/conversations/{id}/products']?.post,
      paths['/api/v1/chat/conversations/{id}/calls']?.post,
      paths['/api/v1/chat/conversations/{id}/calls/{id2}/signal']?.post,
    ];
    const extendedChatRoutesOk = extendedChatOperations.every((operation) =>
      operation?.['x-nexus-integration']?.sourceStatus === 'implemented' &&
      ['BUYER', 'SELLER'].every((role) => operation?.['x-nexus-integration']?.requiredRoles?.includes(role)),
    );
    const chatUploadSchema = paths['/api/v1/chat/conversations/{id}/messages/attachments']?.post?.requestBody?.content?.['multipart/form-data']?.schema;
    const chatUploadOk = chatUploadSchema?.properties?.files?.items?.format === 'binary' && chatUploadSchema?.required?.includes('files');
    const chatRoutesOk = chatRolesRestricted && chatOperationsImplemented && extendedChatRoutesOk && chatUploadOk;
    console.log(`${chatRoutesOk ? 'PASS' : 'FAIL'} Swagger exposes Buyer/Seller-only Chat REST, media upload, presence, product cards and voice-call routes as implemented`);
    if (!chatRoutesOk) failed = true;

    const notificationRoutesOk = Boolean(paths['/api/v1/notifications']?.get && paths['/api/v1/notifications/unread-count']?.get && paths['/api/v1/notifications/{id}/read']?.post && paths['/api/v1/notifications/read-all']?.post && paths['/api/v1/webhooks/sendgrid']?.post && paths['/api/v1/broker/health']?.get && paths['/api/v1/broker/metrics']?.get);
    console.log(`${notificationRoutesOk ? 'PASS' : 'FAIL'} Swagger includes Notification history, signed SendGrid webhook, and protected broker diagnostics`);
    if (!notificationRoutesOk) failed = true;
    const brokerDiagnosticsProtected = ['health', 'metrics'].every((name) => {
      const operation = paths[`/api/v1/broker/${name}`]?.get;
      return Array.isArray(operation?.security) && operation.security.some((entry) => entry?.bearer) &&
        operation?.['x-nexus-integration']?.service === 'notification' &&
        operation?.['x-nexus-integration']?.sourceStatus === 'implemented' &&
        operation?.['x-nexus-integration']?.requiredPrivileges?.includes('SYSTEM.HEALTH.VIEW');
    });
    console.log(`${brokerDiagnosticsProtected ? 'PASS' : 'FAIL'} Notification broker health/metrics require bearer auth and SYSTEM.HEALTH.VIEW`);
    if (!brokerDiagnosticsProtected) failed = true;
    if (!userSearchDocsOk) failed = true;

    const signedDownload = paths['/api/v1/reports/exports/{id}/download']?.get;
    const downloadTokenParam = (signedDownload?.parameters || []).some((parameter) => parameter.name === 'token' && parameter.in === 'query' && parameter.required === true);
    const signedDownloadPublic = Array.isArray(signedDownload?.security) && signedDownload.security.length === 0;
    console.log(`${downloadTokenParam && signedDownloadPublic ? 'PASS' : 'FAIL'} Swagger signed report download documents required token query and no Bearer requirement`);
    if (!downloadTokenParam || !signedDownloadPublic) failed = true;
  }

  const catalog = await readJson('/api/v1/_gateway/routes');
  if (catalog.ok) {
    const summary = catalog.body?.summary;
    console.log(`INFO Gateway route catalog: ${summary?.routeEntries ?? 0} operations; ${summary?.implemented ?? 0} source-implemented; ${summary?.partial ?? 0} partial; ${summary?.smokeOnly ?? 0} smoke-only; ${summary?.policyOnly ?? 0} policy-only.`);
    if (!Array.isArray(catalog.body?.routes) || catalog.body.routes.length === 0) failed = true;
    const auctionRoutes = (catalog.body?.routes || []).filter((route) =>
      (route.path === '/api/v1/auctions' || route.path.startsWith('/api/v1/auctions/')),
    );
    const auctionRoutesImplemented =
      auctionRoutes.length === 10 &&
      auctionRoutes.every((route) => route.upstreamService === 'auction' && route.upstreamSourceStatus === 'implemented');
    console.log(`${auctionRoutesImplemented ? 'PASS' : 'FAIL'} Gateway route catalog exposes all 10 controller-backed Auction operations as implemented`);
    if (!auctionRoutesImplemented) failed = true;
    const commerceHealthRoute = (catalog.body?.routes || []).some((route) =>
      route.path === '/api/v1/health' && route.method === 'GET' &&
      route.upstreamService === 'commerce' && route.upstreamSourceStatus === 'implemented',
    );
    console.log(`${commerceHealthRoute ? 'PASS' : 'FAIL'} Gateway route catalog maps canonical GET /api/v1/health to Commerce`);
    if (!commerceHealthRoute) failed = true;
    const expectedChatCatalogRoutes = [
      ['/api/v1/chat/conversations/{id}/presence', 'GET'],
      ['/api/v1/chat/conversations/{id}/messages/attachments', 'POST'],
      ['/api/v1/chat/conversations/{id}/messages/{id2}/attachments/{id3}', 'GET'],
      ['/api/v1/chat/conversations/{id}/products', 'POST'],
      ['/api/v1/chat/conversations/{id}/calls', 'POST'],
      ['/api/v1/chat/conversations/{id}/calls/{id2}/signal', 'POST'],
    ];
    const chatRouteCatalogOk = Array.isArray(catalog.body?.routes) &&
      catalog.body.routes.some((route) => route.path === '/api/v1/chat/conversations' && route.method === 'POST' && route.upstreamService === 'chat' && route.upstreamSourceStatus === 'implemented') &&
      catalog.body.routes.some((route) => route.path === '/api/v1/chat/conversations/{id}/messages' && route.method === 'POST' && route.upstreamService === 'chat' && route.upstreamSourceStatus === 'implemented') &&
      expectedChatCatalogRoutes.every(([path, method]) => catalog.body.routes.some((route) => route.path === path && route.method === method && route.upstreamService === 'chat' && route.upstreamSourceStatus === 'implemented'));
    console.log(`${chatRouteCatalogOk ? 'PASS' : 'FAIL'} Gateway route catalog includes all new controller-backed Chat presence/media/product/call operations`);
    if (!chatRouteCatalogOk) failed = true;

    const legacyAliasRetained = Array.isArray(catalog.body?.routes) && catalog.body.routes.some((route) =>
      route.path === '/api/v1/identity/auth/login' && route.method === 'POST',
    );
    console.log(`${legacyAliasRetained ? 'PASS' : 'FAIL'} Gateway diagnostics retain the legacy Identity alias`);
    if (!legacyAliasRetained) failed = true;
  }

  const upstreams = await readJson('/api/v1/_gateway/upstreams');
  if (upstreams.ok) {
    for (const service of upstreams.body?.services || []) {
      if (service.service === 'fulfillment') {
        const readinessProbe = service.probePath === '/api/v1/health/ready';
        console.log(`${readinessProbe ? 'PASS' : 'FAIL'} Fulfillment upstream probe targets /api/v1/health/ready`);
        if (!readinessProbe) failed = true;
      }
      if (service.service === 'chat') {
        const readinessProbe = service.probePath === '/api/v1/health/ready';
        console.log(`${readinessProbe ? 'PASS' : 'FAIL'} Chat upstream probe targets /api/v1/health/ready`);
        if (!readinessProbe) failed = true;
      }
      const ok = service.status === 'reachable';
      console.log(`${ok ? 'PASS' : 'FAIL'} upstream ${service.service}: ${service.status}${service.httpStatus ? ` (HTTP ${service.httpStatus})` : ''}; probe=${service.probePath}`);
      if (!ok) {
        failed = true;
        if (service.service === 'commerce' && service.httpStatus === 404) {
          console.log('HINT Commerce /health returned 404. Check COMMERCE_BASE_URL matches COMMERCE_PORT and does not point to Catalog (expected local pairing: Commerce 3102, Catalog 3103, or another distinct pair). Then request the Commerce URL directly.');
        }
        if (service.service === 'fulfillment' && service.httpStatus === 404) {
          console.log('HINT Fulfillment readiness returned 404. Confirm FULFILLMENT_UPSTREAM_PREFIX=/api/v1 and that the Fulfillment service is running the current source.');
        }
      }
    }
    console.log(`INFO Upstream summary: ${upstreams.body?.summary?.reachable ?? 0}/${upstreams.body?.summary?.total ?? 0} reachable.`);
  }

  if (failed) {
    console.error('\nGateway smoke test FAILED. Review the service logs, .env ports/base URLs, database readiness, and upstream implementation status.');
    process.exitCode = 1;
  } else {
    console.log('\nGateway smoke test PASSED. This validates routing metadata and upstream probes, not every business workflow. Use Swagger Try it out to test each operation with valid data and tokens.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
