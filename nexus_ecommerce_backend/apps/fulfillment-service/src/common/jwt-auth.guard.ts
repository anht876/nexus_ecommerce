import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

export interface AuthenticatedRequest {
  user: {
    id: string;
    email: string;
    fullName: string;
    roles: string[];
    permissions: string[];
    sessionId: string;
  };
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}

/**
 * Stateless JWT guard for Fulfillment Service (NEX-PLAT-03).
 *
 * Fulfillment does NOT access the Identity database.
 * Validates JWT signature and required claims only — trusts a valid, unexpired,
 * correctly-signed token issued by Identity.
 *
 * 401 = authentication failure (missing / invalid / expired token)
 * 403 = authorization failure (valid token, insufficient privilege) — enforced by PrivilegeGuard
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers?.['authorization'];
    const token =
      typeof header === 'string' ? header.replace(/^Bearer\s+/i, '') : null;

    if (!token) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A Bearer access token is required.',
      });
    }

    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        email: string;
        fullName?: string;
        sid: string;
        roles?: string[];
        permissions?: string[];
      }>(token, {
        issuer: process.env.JWT_ISSUER || 'nexus-identity-service',
        audience: process.env.JWT_AUDIENCE || 'nexus-client',
      });

      if (!payload.sub || !payload.sid) {
        throw new Error('Required JWT claims missing (sub, sid).');
      }

      request.user = {
        id: payload.sub,
        email: payload.email,
        fullName: payload.fullName ?? '',
        roles: payload.roles ?? [],
        permissions: payload.permissions ?? [],
        sessionId: payload.sid,
      };
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Access token is invalid or expired.',
      });
    }
  }
}
