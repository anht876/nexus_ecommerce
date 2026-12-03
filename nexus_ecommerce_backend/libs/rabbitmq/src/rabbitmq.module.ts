import { DynamicModule, Module } from '@nestjs/common';
import { RabbitMQConnection } from './rabbitmq.connection.js';
import { RabbitMQPublisher } from './publisher.service.js';
import { RabbitMQConsumer } from './consumer.service.js';
import { loadRabbitMQConfig } from './config.js';

export interface RabbitMQModuleOptions {
  url?: string;
}

@Module({})
export class RabbitMQModule {
  static forRoot(options: RabbitMQModuleOptions = {}): DynamicModule {
    const url = options.url ?? loadRabbitMQConfig().url;
    const connection = new RabbitMQConnection(url);
    const publisher = new RabbitMQPublisher(connection);
    const consumer = new RabbitMQConsumer(connection, publisher);

    return {
      module: RabbitMQModule,
      providers: [
        { provide: RabbitMQConnection, useValue: connection },
        { provide: RabbitMQPublisher, useValue: publisher },
        { provide: RabbitMQConsumer, useValue: consumer },
      ],
      exports: [RabbitMQConnection, RabbitMQPublisher, RabbitMQConsumer],
    };
  }
}
