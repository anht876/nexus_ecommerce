import { Module } from '@nestjs/common';
import {
  InternalShippingController,
  ShippingController,
} from './shipping.controller.js';
import { ShippingService } from './shipping.service.js';

@Module({
  controllers: [ShippingController, InternalShippingController],
  providers: [ShippingService],
  exports: [ShippingService],
})
export class ShippingModule {}
