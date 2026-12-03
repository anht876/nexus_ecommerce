import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { RabbitMQConnection, RabbitMQPublisher } from '@nexus/rabbitmq';
import { OutboxRelayService } from './outbox-relay.service.js';

@Module({
  imports: [ConfigModule],
  providers: [
    OutboxRelayService,
    {
      provide: RabbitMQConnection,
      useFactory: (config: ConfigService) =>
        new RabbitMQConnection(
          config.get<string>('RABBITMQ_URL') ||
            'amqp://guest:guest@localhost:5672',
        ),
      inject: [ConfigService],
    },
    {
      provide: RabbitMQPublisher,
      useFactory: (connection: RabbitMQConnection) =>
        new RabbitMQPublisher(connection),
      inject: [RabbitMQConnection],
    },
  ],
  exports: [OutboxRelayService, RabbitMQPublisher],
})
export class OutboxModule {}
