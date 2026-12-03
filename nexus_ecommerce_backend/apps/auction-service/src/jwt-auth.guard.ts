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

export interface OptionalAuthenticatedRequest extends Omit<
  AuthenticatedRequest,
  'user'
> {
  user?: AuthenticatedRequest['user'];
}

/**
 * Stateless JWT guard for Catalog Service.
 *
 * Catalog does NOT have access to the Identity database, so this guard
 * validates the JWT signature and claims only — it does NOT re-query
 * the session table. Session revocation is enforced by Identity; Catalog
 * trusts a valid, unexpired, correctly-signed JWT.
 *
 * Roles and permissions are read from the JWT payload claims (set by
 * Identity when the token is issued).
 *
 * PLAT-03 alignment:
 *   - 401 = authentication failure (missing/invalid/expired token)
 *   - 403 = authorization failure (valid token, insufficient privilege)
 *     This is enforced by PrivilegeGuard.
 *   - clockTolerance: 5s — allowed drift between the Identity node that
 *     mints tokens and this node. Prevents false "not yet valid" /
 *     "expired" rejections on multi-node deployments.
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
        clockTolerance: 5, // PLAT-03: allow 5s clock skew between services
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

/** Validates a supplied token while allowing genuinely anonymous requests. */
@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  constructor(jwt: JwtService) {
    super(jwt);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<OptionalAuthenticatedRequest>();
    const header = request.headers?.['authorization'];
    if (header === undefined) return true;
    return super.canActivate(context);
  }
}
