import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('Gateway health')
@Controller()
export class GatewayHealthController {
  @Get(['health/live', 'api/v1/health/live'])
  @ApiOperation({ summary: 'Liveness probe for the API Gateway' })
  live() {
    return {
      service: 'nexus-api-gateway',
      status: 'ok',
      checkedAt: new Date().toISOString(),
    };
  }

  @Get(['health/ready', 'api/v1/health/ready'])
  @ApiOperation({
    summary: 'Readiness probe; checks that essential configuration is present',
  })
  ready() {
    const identityConfigured = Boolean(
      process.env.GATEWAY_INTERNAL_SECRET &&
      process.env.GATEWAY_INTERNAL_SECRET.length >= 32,
    );
    if (!identityConfigured) {
      throw new ServiceUnavailableException({
        code: 'GATEWAY_AUTH_CONFIGURATION_INVALID',
        message:
          'GATEWAY_INTERNAL_SECRET is missing or shorter than 32 characters.',
      });
    }
    return {
      service: 'nexus-api-gateway',
      status: 'ready',
      identityConfigured: true,
      checkedAt: new Date().toISOString(),
    };
  }
}
