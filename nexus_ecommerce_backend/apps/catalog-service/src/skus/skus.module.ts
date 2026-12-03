import { Module } from '@nestjs/common';
import { SkusController } from './skus.controller.js';
import { SkusService } from './skus.service.js';
import { SkusInternalController } from './skus-internal.controller.js';
import { SkusInternalService } from './skus-internal.service.js';
import { InternalServiceGuard } from './internal-service.guard.js';
import { SellerSkusInternalController } from './seller-skus-internal.controller.js';
import { SkusLookupController } from './skus-lookup.controller.js';

@Module({
  controllers: [
    SkusController,
    SkusInternalController,
    SellerSkusInternalController,
    SkusLookupController,
  ],
  providers: [SkusService, SkusInternalService, InternalServiceGuard],
  exports: [SkusService, SkusInternalService],
})
export class SkusModule {}
