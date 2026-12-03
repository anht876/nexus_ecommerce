import { Global, Module } from '@nestjs/common';
import { RabbitmqClient } from './rabbitmq.client.js';
import { OutboxService } from './outbox.service.js';
import { OutboxPublisherService } from './outbox-publisher.service.js';

/**
 * Global MessagingModule (NEX-CAT-07).
 * Import once in AppModule; then ProductsService/CategoriesService can inject
 * OutboxService without importing this module explicitly. The @Cron publisher
 * runs as long as ScheduleModule.forRoot() is imported at AppModule level.
 */
@Global()
@Module({
  providers: [RabbitmqClient, OutboxService, OutboxPublisherService],
  exports: [RabbitmqClient, OutboxService],
})
export class MessagingModule {}
