import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRED_PRIVILEGES } from './require-privilege.decorator.js';
import type {
  AuthenticatedRequest,
  OptionalAuthenticatedRequest,
} from './jwt-auth.guard.js';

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

    // Defense in depth: if JwtAuthGuard was not applied (misconfigured route),
    // fail with 401 instead of 403 — the caller has not authenticated.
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

/** Applies the declared privileges to logged-in callers, but permits guests. */
@Injectable()
export class OptionalPrivilegeGuard extends PrivilegeGuard {
  constructor(reflector: Reflector) {
    super(reflector);
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<OptionalAuthenticatedRequest>();
    return request.user ? super.canActivate(context) : true;
  }
}
