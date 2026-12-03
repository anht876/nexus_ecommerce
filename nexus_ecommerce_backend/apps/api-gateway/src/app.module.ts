import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ApiGatewayController } from './api-gateway.controller.js';
import { ApiGatewayService } from './api-gateway.service.js';
import { GatewayConfigService } from './gateway-config.service.js';
import { GatewayHealthController } from './gateway-health.controller.js';
import { GatewayDiagnosticsController } from './gateway-diagnostics.controller.js';
import { IdentityAuthorizerService } from './identity-authorizer.service.js';
import { InternalServiceProxyController } from './internal-service-proxy.controller.js';
import {
  GatewayRealtimeController,
  GatewayServiceTokenGuard,
} from './gateway-realtime.controller.js';
import { GatewayRealtimeService } from './gateway-realtime.service.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' })],
  controllers: [
    AppController,
    GatewayHealthController,
    GatewayDiagnosticsController,
    ApiGatewayController,
    GatewayRealtimeController,
    InternalServiceProxyController,
  ],
  providers: [
    AppService,
    GatewayConfigService,
    IdentityAuthorizerService,
    ApiGatewayService,
    GatewayRealtimeService,
    GatewayServiceTokenGuard,
  ],
})
export class AppModule {}
