import { Module } from '@nestjs/common';
import { FulfillmentServiceController } from './fulfillment-service.controller.js';
import { FulfillmentServiceService } from './fulfillment-service.service.js';

@Module({
  imports: [],
  controllers: [FulfillmentServiceController],
  providers: [FulfillmentServiceService],
})
export class FulfillmentServiceModule {}
