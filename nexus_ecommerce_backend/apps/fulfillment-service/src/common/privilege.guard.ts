import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_PRIVILEGES } from './require-privilege.decorator.js';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';

/**
 * Privilege-based authorization guard for the Fulfillment service.
 *
 * Fulfillment does NOT query the Identity database (mirrors Catalog's stateless
 * auth model). The JWT payload populated by JwtAuthGuard already includes the
 * roles and permissions claims that Identity emitted at token-issue time, so
 * this guard simply checks the required privilege codes against that claim.
 */
@Injectable()
export class PrivilegeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_PRIVILEGES,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    // Defense in depth: a misconfigured route without JwtAuthGuard fails
    // closed with 401 rather than silently allowing the request.
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Authentication is required before privilege check.',
      });
    }

    const permissions = new Set(request.user.permissions ?? []);
    const missing = required.filter((code) => !permissions.has(code));
    if (missing.length) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'You do not have permission to perform this action.',
        details: { required: missing },
      });
    }
    return true;
  }
}
