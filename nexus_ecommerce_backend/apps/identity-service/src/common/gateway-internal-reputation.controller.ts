import {
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { ReputationService } from '../reputation/reputation.service.js';
import { GatewayInternalKeyGuard } from './gateway-internal.controller.js';

/** Accept only the Auction caller after the Gateway has validated its service token. */
@Injectable()
export class GatewayAuctionCallerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const caller = request.headers['x-authenticated-service'];
    if (caller !== 'auction') {
      throw new ForbiddenException({
        code: 'INTERNAL_SERVICE_CALLER_FORBIDDEN',
        message:
          'This Identity internal endpoint is reserved for Auction Service.',
      });
    }
    return true;
  }
}

@Injectable()
export class GatewayCommerceCallerGuard implements CanActivate {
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

/** Service-only reputation reads used by auction eligibility checks; never expose via the public API. */
@ApiExcludeController()
@Controller('internal/service-auth')
@UseGuards(GatewayInternalKeyGuard, GatewayAuctionCallerGuard)
export class GatewayInternalReputationController {
  constructor(private readonly reputation: ReputationService) {}

  @Get('users/:id/reputation/eligibility')
  checkAuctionEligibility(
    @Param('id') id: string,
    @Query('action') action: string,
  ) {
    return this.reputation.actionEligibility(id, action);
  }

  @Get('users/:id/reputation/privileges')
  getAuctionPrivileges(@Param('id') id: string) {
    return this.reputation.reputationPrivileges(id);
  }
}

@ApiExcludeController()
@Controller('internal/service-auth')
@UseGuards(GatewayInternalKeyGuard, GatewayCommerceCallerGuard)
export class GatewayInternalCommerceReputationController {
  constructor(private readonly reputation: ReputationService) {}

  @Get('orders/:orderId/rating')
  getOrderRating(@Param('orderId') orderId: string, @Req() request: Request) {
    const buyerId = request.headers['x-buyer-user-id'];
    if (typeof buyerId !== 'string' || !buyerId.trim()) {
      throw new ForbiddenException({
        code: 'BUYER_ID_REQUIRED',
        message: 'Commerce must provide the authenticated buyer id.',
      });
    }
    return this.reputation.getOrderRatingProjection(orderId, buyerId);
  }
}
