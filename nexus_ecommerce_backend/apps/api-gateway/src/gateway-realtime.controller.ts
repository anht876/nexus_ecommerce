import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { GatewayRealtimeService } from './gateway-realtime.service.js';
import { GATEWAY_SERVICES } from './gateway.types.js';
import type { GatewayServiceName } from './gateway.types.js';

type ServiceRequest = Request & { gatewayCallingService?: GatewayServiceName };

@Injectable()
export class GatewayServiceTokenGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ServiceRequest>();
    const caller = request.headers['x-calling-service'];
    const supplied = request.headers['x-service-token'];
    if (
      typeof caller !== 'string' ||
      !GATEWAY_SERVICES.includes(caller as GatewayServiceName)
    ) {
      throw new UnauthorizedException({
        code: 'CALLING_SERVICE_REQUIRED',
        message: 'A valid X-Calling-Service is required.',
      });
    }
    const expected = this.config.get<string>(
      `SERVICE_TOKEN_${caller.toUpperCase()}`,
    );
    if (!expected || expected.length < 32) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_TO_SERVICE_AUTH_NOT_CONFIGURED',
        message: `SERVICE_TOKEN_${caller.toUpperCase()} must contain at least 32 characters.`,
      });
    }
    if (
      typeof supplied !== 'string' ||
      !this.constantTimeEqual(expected, supplied)
    ) {
      throw new UnauthorizedException({
        code: 'SERVICE_TO_SERVICE_TOKEN_INVALID',
        message: 'Valid service-to-service credentials are required.',
      });
    }
    request.gatewayCallingService = caller as GatewayServiceName;
    return true;
  }

  private constantTimeEqual(expected: string, supplied: string): boolean {
    const left = Buffer.from(expected);
    const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  }
}

@ApiExcludeController()
@Controller('internal/v1/realtime')
export class GatewayRealtimeController {
  constructor(private readonly realtime: GatewayRealtimeService) {}

  @Post('events')
  @UseGuards(GatewayServiceTokenGuard)
  publish(@Req() request: ServiceRequest) {
    return this.realtime.publishFromService(
      request.gatewayCallingService!,
      request.body,
    );
  }

  @Get('presence/:userId')
  @UseGuards(GatewayServiceTokenGuard)
  presence(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
  ) {
    return this.realtime.getPresence(userId);
  }
}
