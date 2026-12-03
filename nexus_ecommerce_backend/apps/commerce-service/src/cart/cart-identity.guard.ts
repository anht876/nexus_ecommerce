import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { Request } from 'express';

export interface CartRequest extends Request {
  user?: { id: string; permissions: string[] };
}

@Injectable()
export class CartIdentityGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<CartRequest>();
    const authorization = request.headers.authorization;
    if (!authorization) return true;

    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Authorization must use a Bearer token.',
      });
    }

    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        sid: string;
        permissions?: unknown;
      }>(match[1], {
        issuer:
          this.config.get<string>('JWT_ISSUER') || 'nexus-identity-service',
        audience: this.config.get<string>('JWT_AUDIENCE') || 'nexus-client',
      });
      if (!isUUID(payload.sub) || !payload.sid)
        throw new Error('Required claims missing');
      if (
        payload.permissions !== undefined &&
        (!Array.isArray(payload.permissions) ||
          payload.permissions.some(
            (permission) => typeof permission !== 'string',
          ))
      ) {
        throw new Error('Permissions claim is invalid');
      }
      request.user = {
        id: payload.sub,
        permissions: Array.isArray(payload.permissions)
          ? payload.permissions
          : [],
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
