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
export class GatewayCommerceSellerCallerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.headers['x-authenticated-service'] !== 'commerce') {
      throw new ForbiddenException({
        code: 'INTERNAL_SERVICE_CALLER_FORBIDDEN',
        message:
          'This Identity internal endpoint is reserved for Commerce Service.',
      });
    }
    return true;
  }
}

/** Service-only seller display projection; never exposes credentials or contact data. */
@ApiExcludeController()
@Controller('internal/service-auth')
@UseGuards(GatewayInternalKeyGuard, GatewayCommerceSellerCallerGuard)
export class GatewayInternalSellerController {
  constructor(private readonly db: DataSource) {}

  @Get('users/:id/seller-profile')
  async getSellerProfile(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const rows = (await this.db.query(
      `SELECT u.id,
              u.full_name AS "fullName",
              u.status,
              u.deleted_at AS "deletedAt",
              approved.shop_name AS "shopName"
         FROM users u
         LEFT JOIN LATERAL (
           SELECT r.shop_name
             FROM seller_upgrade_requests r
            WHERE r.user_id = u.id AND r.status = 'APPROVED'
            ORDER BY r.reviewed_at DESC NULLS LAST, r.updated_at DESC, r.id DESC
            LIMIT 1
         ) approved ON TRUE
        WHERE u.id = $1`,
      [id],
    )) as Array<{
      id: string;
      fullName: string;
      deletedAt: Date | null;
      shopName: string | null;
    }>;
    const user = rows[0];
    if (!user || user.deletedAt) {
      return { id, sellerName: '', shopName: '' };
    }

    return {
      id: user.id,
      sellerName: user.fullName?.trim() || user.shopName?.trim() || '',
      shopName: user.shopName?.trim() || '',
    };
  }
}
