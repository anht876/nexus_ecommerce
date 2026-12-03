import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

export interface ChatAuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  sessionId: string;
}

export interface ChatAuthenticatedRequest {
  user: ChatAuthenticatedUser;
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<ChatAuthenticatedRequest>();
    const header = request.headers?.authorization;
    const match =
      typeof header === 'string'
        ? /^Bearer\s+(\S+)$/i.exec(header.trim())
        : null;
    if (!match) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A Bearer access token is required.',
      });
    }

    try {
      const payload = await this.jwt.verifyAsync<{
        sub?: string;
        email?: string;
        fullName?: string;
        sid?: string;
        roles?: unknown;
        permissions?: unknown;
      }>(match[1], {
        issuer: process.env.JWT_ISSUER || 'nexus-identity-service',
        audience: process.env.JWT_AUDIENCE || 'nexus-client',
        clockTolerance: 5,
      });
      if (
        typeof payload.sub !== 'string' ||
        !payload.sub.trim() ||
        typeof payload.sid !== 'string' ||
        !payload.sid.trim() ||
        !Array.isArray(payload.roles) ||
        !payload.roles.every((role) => typeof role === 'string') ||
        !payload.roles.some((role) => role === 'BUYER' || role === 'SELLER')
      ) {
        throw new Error('Required JWT claims are missing or invalid.');
      }
      request.user = {
        id: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : '',
        fullName: typeof payload.fullName === 'string' ? payload.fullName : '',
        roles: payload.roles,
        permissions: Array.isArray(payload.permissions)
          ? payload.permissions.filter(
              (item): item is string => typeof item === 'string',
            )
          : [],
        sessionId: payload.sid,
      };
      return true;
    } catch {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Access token is invalid or expired.',
      });
    }
  }
}
