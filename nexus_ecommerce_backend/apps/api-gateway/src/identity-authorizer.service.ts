import {
  Injectable,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { GatewayConfigService } from './gateway-config.service.js';
import type { GatewayAuthContext } from './gateway.types.js';

type IdentityAuthorizationData =
  GatewayAuthContext | { user?: GatewayAuthContext };

interface IdentityContextEnvelope {
  data?: IdentityAuthorizationData;
  error?: { code?: string; message?: string } | null;
}

@Injectable()
export class IdentityAuthorizerService {
  constructor(private readonly gatewayConfig: GatewayConfigService) {}

  async getCurrentContext(request: Request): Promise<GatewayAuthContext> {
    return this.getCurrentContextFromAuthorization(
      request.headers.authorization,
      this.getRequestId(request),
    );
  }

  async getCurrentContextFromAuthorization(
    authorization: string | undefined,
    requestId = 'gateway-auth-check',
    touchSession = true,
  ): Promise<GatewayAuthContext> {
    if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A Bearer access token is required.',
      });
    }

    const internalSecret = this.gatewayConfig.getGatewayInternalSecret();
    if (!internalSecret || internalSecret.length < 32) {
      throw new ServiceUnavailableException({
        code: 'GATEWAY_AUTH_CONFIGURATION_INVALID',
        message:
          'Gateway-to-Identity authentication is not configured. Set GATEWAY_INTERNAL_SECRET to a secret of at least 32 characters in the shared .env file.',
      });
    }

    const contextUrl = new URL(
      '/api/v1/internal/auth/context',
      this.gatewayConfig.getBaseUrl('identity'),
    );
    let response: Response;
    try {
      response = await fetch(contextUrl, {
        method: 'GET',
        headers: {
          authorization,
          'x-gateway-internal-key': internalSecret,
          'x-request-id': requestId,
          'x-gateway-session-touch': touchSession ? 'true' : 'false',
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(
          Math.min(this.gatewayConfig.getTimeoutMs(), 5000),
        ),
      });
    } catch {
      throw new ServiceUnavailableException({
        code: 'IDENTITY_AUTHORIZATION_UNAVAILABLE',
        message:
          'Identity Service is unavailable; the gateway denied this request instead of bypassing authentication.',
      });
    }

    const body = (await response
      .json()
      .catch(() => null)) as IdentityContextEnvelope | null;
    if (response.status === 401) {
      throw new UnauthorizedException({
        code: body?.error?.code || 'AUTH_TOKEN_INVALID',
        message:
          body?.error?.message ||
          'Access token is invalid, expired, or its session has been revoked.',
      });
    }
    if (response.status === 403) {
      throw new ForbiddenException({
        code: body?.error?.code || 'GATEWAY_IDENTITY_AUTH_FAILED',
        message:
          body?.error?.message ||
          'Identity Service rejected the gateway authorization request.',
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'IDENTITY_AUTHORIZATION_FAILED',
        message: `Identity Service could not validate the current session (HTTP ${response.status}).`,
      });
    }

    const data = body?.data;
    const context: GatewayAuthContext | undefined = data
      ? 'user' in data && data.user
        ? data.user
        : (data as GatewayAuthContext)
      : undefined;
    if (
      !context ||
      typeof context.id !== 'string' ||
      !context.id.trim() ||
      typeof context.sessionId !== 'string' ||
      !context.sessionId.trim() ||
      !Array.isArray(context.roles) ||
      !context.roles.every((role) => typeof role === 'string') ||
      !Array.isArray(context.permissions) ||
      !context.permissions.every((permission) => typeof permission === 'string')
    ) {
      throw new ServiceUnavailableException({
        code: 'IDENTITY_CONTEXT_INVALID',
        message:
          'Identity Service returned an unexpected authorization context.',
      });
    }
    return context;
  }

  private getRequestId(request: Request): string {
    const value = request.headers['x-request-id'];
    if (typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value))
      return value;
    return 'gateway-auth-check';
  }
}
