import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedReportRequest } from './jwt-auth.guard.js';
import { REQUIRED_PRIVILEGES } from './require-privilege.decorator.js';

@Injectable()
export class PrivilegeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_PRIVILEGES,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) return true;

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedReportRequest>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'You do not have permission to perform this action.',
        details: { required },
      });
    }

    // Admins bypass privilege check if role is ADMIN
    if (user.roles?.includes('ADMIN')) {
      return true;
    }

    const permissions = new Set(user.permissions || []);
    const missing = required.filter((code) => !permissions.has(code));

    if (missing.length > 0) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'You do not have permission to perform this action.',
        details: { required: missing },
      });
    }

    return true;
  }
}
