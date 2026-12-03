import { All, Controller, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiGatewayService } from './api-gateway.service.js';

/** Internal-only service routing. This route is protected by a shared service token and an allowlist. */
@ApiExcludeController()
@Controller('internal/v1')
export class InternalServiceProxyController {
  constructor(private readonly gateway: ApiGatewayService) {}

  @All('{*path}')
  async proxy(
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await this.gateway.proxyInternal(request, response);
  }
}
