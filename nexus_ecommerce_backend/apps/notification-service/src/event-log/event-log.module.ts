import { Module } from '@nestjs/common';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { EventLogController } from './event-log.controller.js';
import { EventLogConsumerService } from './event-log-consumer.service.js';
import { EventLogService } from './event-log.service.js';

/**
 * Event log module (NEB-72).
 *
 * Imports its OWN RabbitMQModule.forRoot() instance on purpose: the event-log
 * catch-all consumer must run on a dedicated RabbitMQConsumer/connection,
 * independent from the business consumer in NotificationConsumerModule and
 * from the NOTIFICATION_CONSUMER_ENABLED flag.
 *
 * NEB-77: NotificationEventPublisher moved to OutboxModule — it is outbox-first
 * now and depends on the outbox store, which would make these two modules import
 * each other. EventLogService stays here and gained
 * `recordPublishInTransaction`, used by the outbox relay to write the PUBLISH
 * row inside the transaction that marks a row published.
 *
 * Guards (JwtAuthGuard, PrivilegeGuard) come from the global SecurityModule.
 * EventLogService injects the DataSource provided by the root TypeORM module.
 */
@Module({
  imports: [RabbitMQModule.forRoot()],
  controllers: [EventLogController],
  providers: [EventLogService, EventLogConsumerService],
  exports: [EventLogService, EventLogConsumerService],
})
export class EventLogModule {}
