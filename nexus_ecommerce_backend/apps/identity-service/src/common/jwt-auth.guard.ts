import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import {
  AuthSessionEntity,
  PrivilegeEntity,
  RoleEntity,
  SystemConfigEntity,
  UserEntity,
  UserRoleEntity,
  RolePrivilegeEntity,
} from '../database/entities/identity.entities.js';

export class AuthenticatedRequest {
  user!: {
    id: string;
    email: string;
    fullName: string;
    roles: string[];
    permissions: string[];
    sessionId: string;
    activeMode: 'BUYER' | 'SELLER' | null;
  };
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly db: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers?.authorization;
    const match =
      typeof header === 'string' ? header.match(/^Bearer\s+(.+)$/i) : null;
    if (!match) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A Bearer access token is required.',
      });
    }

    let payload: {
      sub: string;
      email?: string;
      fullName?: string;
      sid: string;
    };
    try {
      payload = await this.jwt.verifyAsync<{
        sub: string;
        email?: string;
        fullName?: string;
        sid: string;
      }>(match[1], {
        issuer: process.env.JWT_ISSUER || 'nexus-identity-service',
        audience: process.env.JWT_AUDIENCE || 'nexus-client',
      });
    } catch {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Access token is invalid or expired.',
      });
    }
    if (!payload.sub || !payload.sid) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_INVALID',
        message: 'Access token is missing required identity claims.',
      });
    }

    try {
      const timeoutConfig = await this.db
        .getRepository(SystemConfigEntity)
        .findOne({ where: { configKey: 'SESSION_TIMEOUT_MINUTES' } });
      const configuredTimeout = Number(timeoutConfig?.configValue ?? 30);
      const sessionTimeoutMinutes =
        Number.isFinite(configuredTimeout) && configuredTimeout > 0
          ? Math.min(Math.floor(configuredTimeout), 1440)
          : 30;
      const row = await this.db
        .getRepository(AuthSessionEntity)
        .createQueryBuilder('s')
        .innerJoin(UserEntity, 'u', 'u.id = s.userId')
        .select('u.id', 'id')
        .addSelect('u.email', 'email')
        .addSelect('u.fullName', 'full_name')
        .addSelect('s.activeMode', 'active_mode')
        .where('u.id = :userId', { userId: payload.sub })
        .andWhere('s.id = :sessionId', { sessionId: payload.sid })
        .andWhere('s.revokedAt IS NULL')
        .andWhere('s.expiresAt > NOW()')
        .andWhere(
          'COALESCE(s.lastUsedAt, s.createdAt) > NOW() - make_interval(mins => CAST(:timeout AS int))',
          { timeout: sessionTimeoutMinutes },
        )
        .andWhere("u.status = 'ACTIVE'")
        .andWhere('u.deletedAt IS NULL')
        .getRawOne<{
          id: string;
          email: string;
          full_name: string;
          active_mode: string | null;
        }>();

      if (!row) {
        throw new UnauthorizedException({
          code: 'AUTH_TOKEN_INVALID',
          message:
            'Access token is invalid, expired, or its session has been revoked.',
        });
      }

      const roleRows = await this.db
        .getRepository(RoleEntity)
        .createQueryBuilder('r')
        .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
        .select('r.code', 'code')
        .where('ur.userId = :userId', { userId: payload.sub })
        .andWhere('r.isDeleted = FALSE')
        .orderBy('r.code', 'ASC')
        .getRawMany<{ code: string }>();
      const permissionRows = await this.db
        .getRepository(PrivilegeEntity)
        .createQueryBuilder('p')
        .innerJoin(RolePrivilegeEntity, 'rp', 'rp.privilegeId = p.id')
        .innerJoin(RoleEntity, 'r', 'r.id = rp.roleId')
        .innerJoin(UserRoleEntity, 'ur', 'ur.roleId = r.id')
        .select('p.code', 'code')
        .where('ur.userId = :userId', { userId: payload.sub })
        .andWhere('r.isDeleted = FALSE')
        .distinct(true)
        .orderBy('p.code', 'ASC')
        .getRawMany<{ code: string }>();

      const roles = roleRows.map((item) => item.code);
      const permissions = permissionRows.map((item) => item.code);
      const availableModes = (['BUYER', 'SELLER'] as const).filter((mode) =>
        roles.includes(mode),
      );
      const activeMode: 'BUYER' | 'SELLER' | null =
        row.active_mode &&
        availableModes.includes(row.active_mode as 'BUYER' | 'SELLER')
          ? (row.active_mode as 'BUYER' | 'SELLER')
          : availableModes.includes('BUYER')
            ? 'BUYER'
            : (availableModes[0] ?? null);

      request.user = {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        roles,
        permissions,
        sessionId: payload.sid,
        activeMode,
      };

      // Gateway WebSocket revalidation is intentionally read-only. It must honor the
      // existing idle timeout instead of extending a session just because a socket is open.
      const shouldTouchSession =
        request.headers?.['x-gateway-session-touch'] !== 'false';
      if (shouldTouchSession) {
        if (row.active_mode !== activeMode) {
          await this.db
            .getRepository(AuthSessionEntity)
            .createQueryBuilder()
            .update(AuthSessionEntity)
            .set({ activeMode, lastUsedAt: () => 'NOW()' })
            .where('id = :sessionId AND revoked_at IS NULL', {
              sessionId: payload.sid,
            })
            .execute();
        } else {
          await this.db
            .getRepository(AuthSessionEntity)
            .createQueryBuilder()
            .update(AuthSessionEntity)
            .set({ lastUsedAt: () => 'NOW()' })
            .where('id = :sessionId AND revoked_at IS NULL', {
              sessionId: payload.sid,
            })
            .execute();
        }
      }
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      // Distinguish a bad token/session from a database outage. Both fail closed,
      // but the Gateway can return 503 instead of falsely reporting an invalid token.
      throw new ServiceUnavailableException({
        code: 'IDENTITY_AUTHORIZATION_UNAVAILABLE',
        message:
          'Identity could not verify the current session because its authorization store is unavailable.',
      });
    }
  }
}
