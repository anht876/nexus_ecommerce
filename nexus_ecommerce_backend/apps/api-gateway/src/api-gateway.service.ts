import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { Request, Response } from 'express';
import { GatewayConfigService } from './gateway-config.service.js';
import { IdentityAuthorizerService } from './identity-authorizer.service.js';
import {
  GATEWAY_DIRECT_PREFIXES,
  GATEWAY_ROUTE_POLICIES,
  GATEWAY_SERVICE_ALIASES,
} from './gateway-routes.js';
import { GATEWAY_SERVICES } from './gateway.types.js';
import type {
  GatewayAuthContext,
  GatewayResolvedRoute,
  GatewayRoutePolicy,
  GatewayServiceName,
} from './gateway.types.js';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
]);

const IDENTITY_PATHS = [
  /^\/auth(?:\/|$)/,
  /^\/me(?:\/|$)/,
  /^\/admin(?:\/|$)/,
  /^\/users\/[^/]+\/reputation(?:\/|$)/,
  /^\/users\/[^/]+\/ratings$/,
  /^\/transactions\/[^/]+\/[^/]+\/ratings$/,
];

const SERVICE_PREFIXES = Object.entries(GATEWAY_SERVICE_ALIASES).map(
  ([service, aliases]) => ({
    service: service as GatewayServiceName,
    prefixes: aliases.map((alias) => `/${alias}`),
  }),
);

const DIRECT_NAMESPACES = Object.entries(GATEWAY_DIRECT_PREFIXES).map(
  ([service, prefixes]) => ({
    service: service as GatewayServiceName,
    prefixes,
  }),
);

interface InternalCallRule {
  caller: GatewayServiceName;
  target: GatewayServiceName;
  method: string;
  path: RegExp;
}

/** Service-to-service allowlist. Add entries only after the target service publishes the matching contract. */
const INTERNAL_CALL_RULES: InternalCallRule[] = [
  // Catalog public read endpoints exist and are safe to call from Commerce.
  {
    caller: 'commerce',
    target: 'catalog',
    method: 'GET',
    path: /^\/(products|categories)(\/[^/]+)?$/,
  },
  // Chat reads a minimal participant role/status projection from Identity.
  {
    caller: 'chat',
    target: 'identity',
    method: 'GET',
    path: /^\/internal\/service-auth\/users\/[^/]+\/chat-profile$/,
  },
  // Commerce reads owner-scoped order rating projection from Identity.
  {
    caller: 'commerce',
    target: 'identity',
    method: 'GET',
    path: /^\/internal\/service-auth\/orders\/[^/]+\/rating$/,
  },
  // Commerce reads a safe seller display projection for order snapshots.
  {
    caller: 'commerce',
    target: 'identity',
    method: 'GET',
    path: /^\/internal\/service-auth\/users\/[^/]+\/seller-profile$/,
  },
  // Commerce reads shipment projection after it has verified buyer ownership.
  {
    caller: 'commerce',
    target: 'fulfillment',
    method: 'GET',
    path: /^\/internal\/shipping\/orders\/[^/]+$/,
  },
  // Identity has this authenticated internal endpoint; Auction must implement a caller before use.
  {
    caller: 'auction',
    target: 'identity',
    method: 'GET',
    path: /^\/internal\/service-auth\/users\/[^/]+\/reputation\/(eligibility|privileges)$/,
  },
];

@Injectable()
export class ApiGatewayService {
  private readonly logger = new Logger(ApiGatewayService.name);

  constructor(
    private readonly gatewayConfig: GatewayConfigService,
    private readonly identityAuthorizer: IdentityAuthorizerService,
  ) {}

  async proxyExternal(request: Request, response: Response): Promise<void> {
    const requestId = this.prepareRequestId(request, response);
    const inboundPath = this.normalizedInboundPath(request);
    const resolved = this.resolveExternalRoute(inboundPath, request.method);
    const context = await this.authorizeExternal(request, resolved.policy);
    await this.forward(
      request,
      response,
      resolved.service,
      resolved.logicalPath,
      requestId,
      context,
    );
  }

  async proxyInternal(request: Request, response: Response): Promise<void> {
    const requestId = this.prepareRequestId(request, response);
    const caller = this.getCallingService(request);
    this.assertServiceToken(request, caller);
    const { target, path } = this.resolveInternalTarget(
      this.normalizedInternalPath(request),
    );
    this.assertInternalCallAllowed(caller, target, request.method, path);

    let context: GatewayAuthContext | undefined;
    if (request.headers.authorization) {
      context = await this.identityAuthorizer.getCurrentContext(request);
    }
    await this.forward(
      request,
      response,
      target,
      path,
      requestId,
      context,
      true,
      caller,
    );
  }

  private prepareRequestId(request: Request, response: Response): string {
    const supplied = request.headers['x-request-id'];
    const requestId =
      typeof supplied === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(supplied)
        ? supplied
        : randomUUID();
    response.setHeader('x-request-id', requestId);
    return requestId;
  }

  private normalizedInboundPath(request: Request): string {
    const url = new URL(request.originalUrl, 'http://gateway.local');
    const raw = url.pathname;
    if (/%(?:2f|5c|00|2e)/i.test(raw) || raw.includes('\\')) {
      throw new NotFoundException({
        code: 'GATEWAY_PATH_INVALID',
        message: 'Encoded separators and traversal paths are not accepted.',
      });
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      throw new NotFoundException({
        code: 'GATEWAY_PATH_INVALID',
        message: 'Malformed URL path.',
      });
    }
    const normalized =
      decoded.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    if (normalized.split('/').some((part) => part === '.' || part === '..')) {
      throw new NotFoundException({
        code: 'GATEWAY_PATH_INVALID',
        message: 'Path traversal is not accepted.',
      });
    }
    if (normalized !== '/api/v1' && !normalized.startsWith('/api/v1/')) {
      throw new NotFoundException({
        code: 'GATEWAY_API_VERSION_REQUIRED',
        message: 'Public API requests must use /api/v1.',
      });
    }
    return normalized;
  }

  private resolveExternalRoute(
    path: string,
    methodInput: string,
  ): GatewayResolvedRoute {
    const method =
      methodInput.toUpperCase() === 'HEAD' ? 'GET' : methodInput.toUpperCase();
    let relative = path === '/api/v1' ? '/' : path.slice('/api/v1'.length);
    if (!relative.startsWith('/')) relative = `/${relative}`;

    let service: GatewayServiceName | undefined;
    let logicalPath = relative;

    if (relative === '/identity' || relative.startsWith('/identity/')) {
      service = 'identity';
      logicalPath = relative.slice('/identity'.length) || '/';
    } else if (
      relative === '/admin/reports' ||
      relative.startsWith('/admin/reports/')
    ) {
      // This namespace is owned by Reporting, not Identity's general /admin route prefix.
      service = 'reporting';
    } else if (
      relative === '/admin/inventory' ||
      relative.startsWith('/admin/inventory/')
    ) {
      // Inventory administration is owned by Fulfillment, not Identity's /admin namespace.
      service = 'fulfillment';
    } else if (
      relative === '/admin/orders' ||
      relative.startsWith('/admin/orders/')
    ) {
      // Admin Order Management is owned by Commerce, not Identity's /admin namespace.
      service = 'commerce';
    } else if (relative === '/me/wallet') {
      service = 'commerce';
    } else if (IDENTITY_PATHS.some((pattern) => pattern.test(relative))) {
      service = 'identity';
    } else {
      const alias = SERVICE_PREFIXES.find(({ prefixes }) =>
        prefixes.some(
          (prefix) => relative === prefix || relative.startsWith(`${prefix}/`),
        ),
      );
      if (alias) {
        service = alias.service;
        const matched = alias.prefixes.find(
          (prefix) => relative === prefix || relative.startsWith(`${prefix}/`),
        )!;
        logicalPath = relative.slice(matched.length) || '/';
      } else {
        const direct = DIRECT_NAMESPACES.find(({ prefixes }) =>
          prefixes.some(
            (prefix) =>
              relative === prefix || relative.startsWith(`${prefix}/`),
          ),
        );
        service = direct?.service;
      }
    }

    if (!service || !GATEWAY_SERVICES.includes(service)) {
      throw new NotFoundException({
        code: 'GATEWAY_ROUTE_NOT_FOUND',
        message: 'No upstream service is configured for this API path.',
      });
    }

    const policy = GATEWAY_ROUTE_POLICIES.find(
      (item) =>
        item.service === service &&
        item.method === method &&
        item.path.test(logicalPath),
    );
    if (!policy) {
      throw new ForbiddenException({
        code: 'GATEWAY_POLICY_NOT_CONFIGURED',
        message:
          'This endpoint has no explicit gateway authorization policy and is blocked by default. Add a policy tied to an SRS privilege before exposing it.',
      });
    }
    return { service, logicalPath, policy };
  }

  private async authorizeExternal(
    request: Request,
    policy: GatewayRoutePolicy,
  ): Promise<GatewayAuthContext | undefined> {
    if (policy.anonymous) return undefined;
    if (policy.optionalAuth && !request.headers.authorization) return undefined;
    const context = await this.identityAuthorizer.getCurrentContext(request);
    const granted = new Set(context.permissions || []);
    const requiredPermissions = policy.permissions || [];
    const missing = requiredPermissions.filter(
      (permission) => !granted.has(permission),
    );
    if (missing.length) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'You do not have permission to perform this action.',
        details: { required: missing },
      });
    }
    const requiredRoles = policy.roles || [];
    if (
      requiredRoles.length &&
      !requiredRoles.some((role) => context.roles.includes(role))
    ) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_ROLE',
        message: 'Your role is not allowed to perform this action.',
        details: { requiredRoles },
      });
    }
    return context;
  }

  private normalizedInternalPath(request: Request): string {
    const url = new URL(request.originalUrl, 'http://gateway.local');
    const raw = url.pathname;
    if (/%(?:2f|5c|00|2e)/i.test(raw) || raw.includes('\\')) {
      throw new NotFoundException({
        code: 'GATEWAY_PATH_INVALID',
        message: 'Encoded separators and traversal paths are not accepted.',
      });
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      throw new NotFoundException({
        code: 'GATEWAY_PATH_INVALID',
        message: 'Malformed URL path.',
      });
    }
    const normalized =
      decoded.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    const prefix = '/internal/v1';
    if (normalized !== prefix && !normalized.startsWith(`${prefix}/`)) {
      throw new NotFoundException({
        code: 'INTERNAL_ROUTE_NOT_FOUND',
        message: 'Unknown internal route.',
      });
    }
    const result = normalized.slice(prefix.length) || '/';
    if (result.split('/').some((part) => part === '.' || part === '..')) {
      throw new NotFoundException({
        code: 'GATEWAY_PATH_INVALID',
        message: 'Path traversal is not accepted.',
      });
    }
    return result;
  }

  private resolveInternalTarget(relativePath: string): {
    target: GatewayServiceName;
    path: string;
  } {
    const segments = relativePath.split('/').filter(Boolean);
    const target = segments.shift() as GatewayServiceName | undefined;
    if (!target || !GATEWAY_SERVICES.includes(target)) {
      throw new NotFoundException({
        code: 'INTERNAL_TARGET_NOT_FOUND',
        message: 'Target service is not configured.',
      });
    }
    const path = `/${segments.join('/')}` || '/';
    return { target, path };
  }

  private getCallingService(request: Request): GatewayServiceName {
    const value = request.headers['x-calling-service'];
    if (
      typeof value !== 'string' ||
      !GATEWAY_SERVICES.includes(value as GatewayServiceName)
    ) {
      throw new UnauthorizedException({
        code: 'CALLING_SERVICE_REQUIRED',
        message: 'A valid X-Calling-Service service identity is required.',
      });
    }
    return value as GatewayServiceName;
  }

  private assertServiceToken(
    request: Request,
    caller: GatewayServiceName,
  ): void {
    const expected = this.gatewayConfig.getServiceToServiceToken(caller);
    const supplied = request.headers['x-service-token'];
    if (!expected || expected.length < 32) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_TO_SERVICE_AUTH_NOT_CONFIGURED',
        message: `Set SERVICE_TOKEN_${caller.toUpperCase()} to a secret of at least 32 characters before enabling calls from this service.`,
      });
    }
    if (
      typeof supplied !== 'string' ||
      !this.constantTimeEqual(expected, supplied)
    ) {
      throw new UnauthorizedException({
        code: 'SERVICE_TO_SERVICE_TOKEN_INVALID',
        message: 'Valid service-to-service credentials are required.',
      });
    }
  }

  private assertInternalCallAllowed(
    caller: GatewayServiceName,
    target: GatewayServiceName,
    method: string,
    path: string,
  ): void {
    const allowed = INTERNAL_CALL_RULES.some(
      (rule) =>
        rule.caller === caller &&
        rule.target === target &&
        rule.method === method.toUpperCase() &&
        rule.path.test(path),
    );
    if (!allowed) {
      throw new ForbiddenException({
        code: 'INTERNAL_CALL_NOT_ALLOWED',
        message: `Service ${caller} is not allowed to call ${target} ${method.toUpperCase()} ${path}.`,
      });
    }
  }

  private constantTimeEqual(expected: string, supplied: string): boolean {
    const left = Buffer.from(expected);
    const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  }

  private async forward(
    request: Request,
    response: Response,
    service: GatewayServiceName,
    logicalPath: string,
    requestId: string,
    context?: GatewayAuthContext,
    isInternal = false,
    callingService?: GatewayServiceName,
  ): Promise<void> {
    const targetUrl = this.buildTargetUrl(
      service,
      logicalPath,
      request.originalUrl,
      isInternal,
    );
    const headers = this.buildForwardHeaders(
      request.headers,
      requestId,
      context,
      isInternal,
      callingService,
      service,
    );
    const contentType = request.headers['content-type'];
    if (
      typeof contentType === 'string' &&
      contentType.startsWith('multipart/form-data;')
    ) {
      headers['content-type'] = contentType;
    }
    const transport =
      targetUrl.protocol === 'https:' ? httpsRequest : httpRequest;

    const startedAt = Date.now();
    await new Promise<void>((resolve) => {
      let settled = false;
      const logUpstreamFailure = (status: number, code: string) => {
        const details = `requestId=${requestId} service=${service} method=${request.method} path=${targetUrl.pathname} status=${status} code=${code} durationMs=${Date.now() - startedAt}`;
        if (status >= 500) this.logger.error(details);
        else this.logger.warn(details);
      };
      const fail = (status: number, code: string, message: string) => {
        if (settled) return;
        settled = true;
        logUpstreamFailure(status, code);
        if (!response.headersSent) {
          response.status(status).json({
            data: null,
            meta: { requestId },
            error: { code, message },
          });
        } else {
          response.destroy();
        }
        resolve();
      };

      const upstreamRequest = transport(
        targetUrl,
        {
          method: request.method,
          headers,
        },
        (upstreamResponse) => {
          if (settled) return;
          settled = true;
          response.status(upstreamResponse.statusCode || 502);
          for (const [key, value] of Object.entries(upstreamResponse.headers)) {
            if (
              value === undefined ||
              HOP_BY_HOP_HEADERS.has(key.toLowerCase()) ||
              key.toLowerCase() === 'x-request-id' ||
              key.toLowerCase().startsWith('access-control-allow-')
            )
              continue;
            response.setHeader(key, value);
          }
          if (!response.hasHeader('x-request-id'))
            response.setHeader('x-request-id', requestId);
          upstreamResponse.on('error', (error: NodeJS.ErrnoException) => {
            this.logger.error(
              `requestId=${requestId} service=${service} method=${request.method} path=${targetUrl.pathname} code=${error.code || 'UPSTREAM_STREAM_ERROR'} durationMs=${Date.now() - startedAt}`,
            );
            response.destroy();
            resolve();
          });
          upstreamResponse.pipe(response);
          upstreamResponse.on('end', resolve);
          response.on('close', () => {
            if (!upstreamResponse.destroyed) upstreamResponse.destroy();
            resolve();
          });
        },
      );

      upstreamRequest.setTimeout(this.gatewayConfig.getTimeoutMs(), () => {
        const timeoutError = new Error(
          'Gateway upstream request timed out.',
        ) as NodeJS.ErrnoException;
        timeoutError.code = 'ETIMEDOUT';
        upstreamRequest.destroy(timeoutError);
      });
      upstreamRequest.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'ETIMEDOUT') {
          fail(
            504,
            'UPSTREAM_TIMEOUT',
            `The ${service} service did not respond before the configured timeout.`,
          );
          return;
        }
        fail(
          502,
          'UPSTREAM_SERVICE_UNAVAILABLE',
          `The ${service} service could not be reached or did not respond.`,
        );
      });
      let bodyBytes = 0;
      let bodyTooLarge = false;
      request.on('data', (chunk: Buffer | string) => {
        if (bodyTooLarge) return;
        bodyBytes += Buffer.isBuffer(chunk)
          ? chunk.length
          : Buffer.byteLength(chunk);
        if (bodyBytes > this.gatewayConfig.getMaxBodyBytes()) {
          bodyTooLarge = true;
          request.unpipe(upstreamRequest);
          upstreamRequest.destroy();
          fail(
            413,
            'GATEWAY_REQUEST_BODY_TOO_LARGE',
            'Request body exceeds the configured Gateway size limit.',
          );
          request.resume();
        }
      });
      request.on('aborted', () =>
        upstreamRequest.destroy(new Error('Client aborted the request.')),
      );
      request.pipe(upstreamRequest);
    });
  }

  private buildTargetUrl(
    service: GatewayServiceName,
    logicalPath: string,
    originalUrl: string,
    isInternal = false,
  ): URL {
    const base = new URL(this.gatewayConfig.getBaseUrl(service));
    const prefix =
      isInternal &&
      service === 'fulfillment' &&
      logicalPath.startsWith('/internal/')
        ? ''
        : this.gatewayConfig.getUpstreamPrefix(service);
    const path = logicalPath === '/' ? '' : this.encodePath(logicalPath);
    const basePath = base.pathname.replace(/\/+$/, '');
    const combined = [basePath, prefix, path]
      .filter(Boolean)
      .join('/')
      .replace(/\/{2,}/g, '/');
    base.pathname = combined.startsWith('/') ? combined : `/${combined}`;
    base.search = new URL(originalUrl, 'http://gateway.local').search;
    base.hash = '';
    return base;
  }

  private encodePath(path: string): string {
    return path
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
  }

  private buildForwardHeaders(
    incoming: IncomingHttpHeaders,
    requestId: string,
    context?: GatewayAuthContext,
    isInternal = false,
    callingService?: GatewayServiceName,
    targetService?: GatewayServiceName,
  ): OutgoingHttpHeaders {
    const headers: OutgoingHttpHeaders = {};
    const connectionTokens =
      typeof incoming.connection === 'string'
        ? incoming.connection
            .split(',')
            .map((token) => token.trim().toLowerCase())
        : [];
    for (const [name, value] of Object.entries(incoming)) {
      const lower = name.toLowerCase();
      if (
        value === undefined ||
        HOP_BY_HOP_HEADERS.has(lower) ||
        connectionTokens.includes(lower)
      )
        continue;
      if (
        [
          'x-service-token',
          'x-calling-service',
          'x-gateway-internal-key',
          'x-authenticated-service',
          'x-gateway-service',
          'x-nexus-user-id',
          'x-nexus-user-roles',
          'x-nexus-user-permissions',
          'x-nexus-active-mode',
        ].includes(lower)
      )
        continue;
      headers[lower] = value;
    }
    headers['x-request-id'] = requestId;
    headers['x-gateway-service'] = 'nexus-api-gateway';
    if (isInternal && callingService) {
      headers['x-authenticated-service'] = callingService;
      const serviceToken =
        this.gatewayConfig.getServiceToServiceToken(callingService);
      if (!serviceToken || serviceToken.length < 32) {
        throw new ServiceUnavailableException({
          code: 'SERVICE_TO_SERVICE_AUTH_NOT_CONFIGURED',
          message: 'Calling service token is not configured.',
        });
      }
      headers['x-service-token'] = serviceToken;
    }
    if (isInternal && targetService === 'identity') {
      const internalSecret = this.gatewayConfig.getGatewayInternalSecret();
      if (!internalSecret || internalSecret.length < 32) {
        throw new ServiceUnavailableException({
          code: 'GATEWAY_INTERNAL_AUTH_NOT_CONFIGURED',
          message:
            'Cannot forward an internal call to Identity until GATEWAY_INTERNAL_SECRET is configured.',
        });
      }
      headers['x-gateway-internal-key'] = internalSecret;
    }
    if (context) {
      headers['x-nexus-user-id'] = context.id;
      headers['x-nexus-user-roles'] = JSON.stringify(context.roles);
      headers['x-nexus-user-permissions'] = JSON.stringify(context.permissions);
      if (context.activeMode)
        headers['x-nexus-active-mode'] = context.activeMode;
    }
    return headers;
  }
}
