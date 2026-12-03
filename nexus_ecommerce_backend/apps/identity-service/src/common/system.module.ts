import { Module } from '@nestjs/common';
import {
  AdminSystemController,
  HealthController,
} from './admin-system.controller.js';
import {
  GatewayInternalController,
  GatewayInternalKeyGuard,
} from './gateway-internal.controller.js';
import {
  GatewayAuctionCallerGuard,
  GatewayCommerceCallerGuard,
  GatewayInternalCommerceReputationController,
  GatewayInternalReputationController,
} from './gateway-internal-reputation.controller.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { SecurityModule } from './security.module.js';
import {
  GatewayChatCallerGuard,
  GatewayInternalChatController,
} from './gateway-internal-chat.controller.js';
import {
  GatewayCommerceSellerCallerGuard,
  GatewayInternalSellerController,
} from './gateway-internal-seller.controller.js';

@Module({
  imports: [SecurityModule, ReputationModule],
  controllers: [
    AdminSystemController,
    HealthController,
    GatewayInternalController,
    GatewayInternalReputationController,
    GatewayInternalCommerceReputationController,
    GatewayInternalChatController,
    GatewayInternalSellerController,
  ],
  providers: [
    GatewayInternalKeyGuard,
    GatewayAuctionCallerGuard,
    GatewayCommerceCallerGuard,
    GatewayChatCallerGuard,
    GatewayCommerceSellerCallerGuard,
  ],
})
export class SystemModule {}
