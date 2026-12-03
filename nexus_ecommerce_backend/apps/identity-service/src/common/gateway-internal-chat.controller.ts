import {
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { GatewayInternalKeyGuard } from './gateway-internal.controller.js';

@Injectable()
export class GatewayChatCallerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.headers['x-authenticated-service'] !== 'chat') {
      throw new ForbiddenException({
        code: 'INTERNAL_SERVICE_CALLER_FORBIDDEN',
        message:
          'This Identity internal endpoint is reserved for Chat Service.',
      });
    }
    return true;
  }
}

/** Minimal participant lookup for Chat; never exposes email, phone or private profile data. */
@ApiExcludeController()
@Controller('internal/service-auth')
@UseGuards(GatewayInternalKeyGuard, GatewayChatCallerGuard)
export class GatewayInternalChatController {
  constructor(private readonly db: DataSource) {}

  @Get('users/:id/chat-profile')
  async getChatProfile(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const rows = (await this.db.query(
      `SELECT u.id,
              u.full_name AS "fullName",
              u.status,
              u.deleted_at AS "deletedAt",
              COALESCE(
                ARRAY_AGG(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL),
                ARRAY[]::text[]
              ) AS roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id AND r.is_deleted = FALSE
        WHERE u.id = $1
        GROUP BY u.id, u.full_name, u.status, u.deleted_at`,
      [id],
    )) as Array<{
      id: string;
      fullName: string;
      status: string;
      deletedAt: Date | null;
      roles: string[];
    }>;
    const user = rows[0];
    if (!user || user.deletedAt) {
      return {
        id,
        fullName: '',
        status: 'DELETED',
        roles: [],
      };
    }
    return {
      id: user.id,
      fullName: user.fullName,
      status: user.status,
      roles: user.roles || [],
    };
  }
}
