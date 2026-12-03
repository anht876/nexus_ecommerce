import {
  CanActivate,
  Controller,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  Get,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';

@Injectable()
export class GatewayInternalKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const expected = this.config.get<string>('GATEWAY_INTERNAL_SECRET');
    const supplied = request.headers['x-gateway-internal-key'];
    if (!expected || expected.length < 32) {
      throw new ServiceUnavailableException({
        code: 'GATEWAY_INTERNAL_AUTH_NOT_CONFIGURED',
        message:
          'GATEWAY_INTERNAL_SECRET must be configured with at least 32 characters.',
      });
    }
    if (
      typeof supplied !== 'string' ||
      !this.constantTimeEqual(expected, supplied)
    ) {
      throw new UnauthorizedException({
        code: 'GATEWAY_INTERNAL_AUTH_FAILED',
        message: 'This endpoint is reserved for the authenticated API Gateway.',
      });
    }
    return true;
  }

  private constantTimeEqual(expected: string, supplied: string): boolean {
    const left = Buffer.from(expected);
    const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  }
}

@ApiExcludeController()
@Controller('internal/auth')
export class GatewayInternalController {
  @Get('context')
  @UseGuards(GatewayInternalKeyGuard, JwtAuthGuard)
  getCurrentAuthorizationContext(@Req() request: AuthenticatedRequest) {
    return { user: request.user };
  }
}
