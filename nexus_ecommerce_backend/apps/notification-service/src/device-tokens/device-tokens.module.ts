import { Module } from '@nestjs/common';
import { DeviceTokensController } from './device-tokens.controller.js';
import { DeviceTokensService } from './device-tokens.service.js';

/**
 * Device token module (NEB-76). The controller exposes register/unregister
 * for the caller's own devices (JWT user id only). The service is exported
 * for the channels layer (push target resolution and confirmed-dead token
 * cleanup). Guards come from the global SecurityModule.
 */
@Module({
  controllers: [DeviceTokensController],
  providers: [DeviceTokensService],
  exports: [DeviceTokensService],
})
export class DeviceTokensModule {}
