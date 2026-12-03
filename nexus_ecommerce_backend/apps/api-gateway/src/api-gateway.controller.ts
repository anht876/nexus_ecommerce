import { All, Controller, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiGatewayService } from './api-gateway.service.js';

@ApiExcludeController()
@Controller('api/v1')
export class ApiGatewayController {
  constructor(private readonly gateway: ApiGatewayService) {}

  @All('{*path}')
  async proxy(
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await this.gateway.proxyExternal(request, response);
  }
}
