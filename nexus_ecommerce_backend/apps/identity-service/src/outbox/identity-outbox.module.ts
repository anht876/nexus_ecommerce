import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { IdentityOutboxRelayService } from './identity-outbox-relay.service.js';
import { AuctionPaymentTimeoutConsumer } from '../reputation/auction-payment-timeout.consumer.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { OrderCompletedConsumer } from '../reputation/order-completed.consumer.js';

@Module({
  imports: [ConfigModule, RabbitMQModule.forRoot(), ReputationModule],
  providers: [
    IdentityOutboxRelayService,
    AuctionPaymentTimeoutConsumer,
    OrderCompletedConsumer,
  ],
})
export class IdentityOutboxModule {}
