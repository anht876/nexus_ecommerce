import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  email?: string;
  roles: string[];
  permissions: string[];
}

export class AuthenticatedReportRequest {
  user?: AuthenticatedUser;
  headers?: any;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedReportRequest>();
    const authorization = request.headers?.authorization;

    if (!authorization) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message:
          'A Bearer access token is required to access reporting endpoints.',
      });
    }

    const match =
      typeof authorization === 'string'
        ? authorization.match(/^Bearer\s+(.+)$/i)
        : null;
    if (!match) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Authorization header must use the Bearer scheme.',
      });
    }

    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        email?: string;
        roles?: string[];
        permissions?: string[];
      }>(match[1], {
        secret: this.config.get<string>('JWT_SECRET'),
      });

      if (!payload.sub) {
        throw new Error('Required sub claim missing in token');
      }

      request.user = {
        id: payload.sub,
        email: payload.email,
        roles: Array.isArray(payload.roles) ? payload.roles : [],
        permissions: Array.isArray(payload.permissions)
          ? payload.permissions
          : [],
      };

      return true;
    } catch (err: any) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Access token is invalid or expired.',
      });
    }
  }
}
