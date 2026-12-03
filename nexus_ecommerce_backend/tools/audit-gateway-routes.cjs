#!/usr/bin/env node
/**
 * Static public-route contract audit. Read-only for other services.
 * Parses Nest decorators, cross-checks explicit Gateway policies and detects
 * obsolete policies. Fail closed on missing / unexpectedly published routes.
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const services = ['identity', 'catalog', 'commerce', 'auction', 'fulfillment', 'notification', 'reporting', 'chat'];
const apiRoot = path.join(root, 'apps');
const routes = [];
const excluded = [];
function decorator(node, name, source) {
  return (ts.getDecorators(node) || []).find((value) => ts.isCallExpression(value.expression)
    && value.expression.expression.getText(source) === name);
}
function decoratorPaths(value) {
  const arg = value.expression.arguments[0];
  if (!arg) return [''];
  if (ts.isStringLiteral(arg)) return [arg.text];
  if (ts.isArrayLiteralExpression(arg) && arg.elements.every(ts.isStringLiteral)) {
    return arg.elements.map((part) => part.text);
  }
  throw new Error(`Cannot statically resolve a route decorator: ${arg.getText()}`);
}
function filesIn(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    const filename = path.join(dir, item.name);
    return item.isDirectory() ? filesIn(filename) : filename.endsWith('.controller.ts') ? [filename] : [];
  });
}
function isNotPublic(route) {
  if (route.startsWith('/internal/') || route === '/internal' || route === '/') return true;
  // Health probes are not part of the Gateway's frontend business API, apart
  // from Commerce's explicitly mapped /api/v1/health diagnostic endpoint.
  if (route.startsWith('/health') && route !== '/health') return true;
  if (route === '/metrics') return true; // Auction Prometheus scrape endpoint
  if (route.startsWith('/reports/consumer/')) return true; // Reporting maintenance
  if (route.startsWith('/reports/events/')) return true; // Reporting projection ingress
  return false;
}
for (const service of services) {
  for (const file of filesIn(path.join(apiRoot, `${service}-service`, 'src'))) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    if (source.parseDiagnostics.length) throw new Error(`Invalid TypeScript: ${file}`);
    for (const statement of source.statements) {
      if (!ts.isClassDeclaration(statement)) continue;
      const controller = decorator(statement, 'Controller', source);
      if (!controller) continue;
      for (const method of statement.members) {
        if (!ts.isMethodDeclaration(method)) continue;
        for (const kind of ['Get', 'Post', 'Put', 'Patch', 'Delete']) {
          const action = decorator(method, kind, source);
          if (!action) continue;
          for (const prefix of decoratorPaths(controller)) {
            for (const suffix of decoratorPaths(action)) {
              const route = `/${[prefix, suffix].filter(Boolean).join('/')}`;
              const item = { service, method: kind.toUpperCase(), route, file: path.relative(root, file) };
              (isNotPublic(route) ? excluded : routes).push(item);
            }
          }
        }
      }
    }
  }
}

// Reuse the exact real policy objects instead of reimplementing regex logic.
const sourceFile = path.join(root, 'apps/api-gateway/src/gateway-routes.ts');
const compiled = ts.transpileModule(fs.readFileSync(sourceFile, 'utf8'), {
  fileName: sourceFile,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exported = { exports: {} };
new Function('module', 'exports', compiled)(exported, exported.exports);
const policies = exported.exports.GATEWAY_ROUTE_POLICIES;
const samplePath = (route) => route.replace(/:[A-Za-z][\w]*/g, '00000000-0000-4000-8000-000000000001');
const matches = (item, policy) => item.service === policy.service && item.method === policy.method && policy.path.test(samplePath(item.route));
const missing = routes.filter((route) => !policies.some((policy) => matches(route, policy)));
const obsolete = policies.filter((policy) => !routes.some((route) => matches(route, policy)));
const duplicates = policies.filter((policy, idx) => policies.findIndex((other) =>
  other.service === policy.service && other.method === policy.method && other.path.source === policy.path.source) !== idx);
const sensitive = [
  ['reporting', 'POST', '/reports/events/ingest'],
  ['reporting', 'POST', '/reports/events/batch'],
  ['reporting', 'POST', '/reports/consumer/rebuild'],
  ['reporting', 'POST', '/reports/consumer/restart'],
  ['auction', 'GET', '/metrics'],
];
const leaked = sensitive.filter(([service, method, route]) => policies.some((p) => p.service === service && p.method === method && p.path.test(route)));

console.log(`[check:routes] ${routes.length} public controller operations / ${excluded.length} nonpublic operations / ${policies.length} Gateway policies.`);
for (const route of missing) console.error(`[check:routes] MISSING: ${route.service} ${route.method} ${route.route} (${route.file})`);
for (const policy of obsolete) console.error(`[check:routes] OBSOLETE: ${policy.service} ${policy.method} ${policy.path}`);
for (const policy of duplicates) console.error(`[check:routes] DUPLICATE: ${policy.service} ${policy.method} ${policy.path}`);
for (const [service, method, route] of leaked) console.error(`[check:routes] EXPOSED INTERNAL: ${service} ${method} ${route}`);
if (missing.length || obsolete.length || duplicates.length || leaked.length) process.exitCode = 1;
else console.log('[check:routes] PASS — complete policy coverage, no orphan/duplicate policies and no exposed ingestion/maintenance routes.');
