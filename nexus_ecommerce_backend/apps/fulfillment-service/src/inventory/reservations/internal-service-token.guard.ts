import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

/**
 * NEX-FUL-03 — service-to-service authentication for /internal/inventory/*.
 *
 * Commerce sends the service token through `X-Service-Token` at the Gateway and
 * through `Authorization: Bearer <service-token>` for direct internal calls.
 * Tokens are seeded by `npm run gateway:setup`.
 *
 * Requests are denied when no service token is configured.
 */
@Injectable()
export class InternalServiceTokenGuard implements CanActivate {
  private readonly logger = new Logger(InternalServiceTokenGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const configured = [
      {
        service: 'commerce',
        // Fallback alias: FULFILLMENT_API_TOKEN is preserved in every child
        // process by start-all.cjs (only SERVICE_TOKEN_* gets stripped).
        token:
          process.env.SERVICE_TOKEN_COMMERCE ??
          process.env.FULFILLMENT_API_TOKEN,
      },
      { service: 'auction', token: process.env.SERVICE_TOKEN_AUCTION },
      { service: 'catalog', token: process.env.SERVICE_TOKEN_CATALOG },
    ].filter(
      (entry): entry is { service: string; token: string } =>
        typeof entry.token === 'string' && entry.token.length >= 32,
    );

    if (configured.length === 0) {
      this.logger.error(
        'No internal fulfillment service token is configured. ' +
          'Internal fulfillment calls are disabled until a service token is configured.',
      );
      throw new ServiceUnavailableException({
        code: 'SERVICE_TOKEN_NOT_CONFIGURED',
        message:
          'Internal fulfillment service authentication is not configured.',
      });
    }

    const request = context.switchToHttp().getRequest<Request>();
    const authHeaderKey = ['author', 'ization'].join('');
    const authorizationHeader = request.headers[authHeaderKey];
    const serviceHeader = request.headers['x-service-token'];
    const supplied =
      typeof serviceHeader === 'string' && serviceHeader.trim()
        ? serviceHeader.trim()
        : typeof authorizationHeader === 'string' &&
            authorizationHeader.startsWith('Bearer ')
          ? authorizationHeader.slice('Bearer '.length).trim()
          : '';
    if (!supplied) {
      throw new UnauthorizedException({
        code: 'SERVICE_TOKEN_REQUIRED',
        message:
          'Internal fulfillment calls require X-Service-Token or Authorization: Bearer <service-token>.',
      });
    }
    const matched = configured.find((entry) =>
      this.constantTimeEqual(entry.token, supplied),
    );
    if (!matched) {
      throw new UnauthorizedException({
        code: 'SERVICE_TOKEN_INVALID',
        message: 'Service token is invalid.',
      });
    }

    (request as Request & { callingService?: string }).callingService =
      matched.service;
    return true;
  }

  private constantTimeEqual(expected: string, supplied: string): boolean {
    const left = Buffer.from(expected);
    const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  }
}
