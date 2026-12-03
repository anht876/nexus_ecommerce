import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { ShippingModule } from '../shipping/shipping.module.js';
import { ReservationsModule } from '../inventory/reservations/reservations.module.js';
import { FulfillmentOutboxPublisherService } from './fulfillment-outbox-publisher.service.js';
import { OrderPaidConsumer } from './order-paid.consumer.js';

@Module({
  imports: [
    ConfigModule,
    RabbitMQModule.forRoot(),
    ShippingModule,
    ReservationsModule,
  ],
  providers: [FulfillmentOutboxPublisherService, OrderPaidConsumer],
  exports: [FulfillmentOutboxPublisherService, OrderPaidConsumer],
})
export class FulfillmentMessagingModule {}
