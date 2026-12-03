import { Module } from '@nestjs/common';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { BrokerRuntimeModule } from '../broker-health/broker-runtime.module.js';
import { EventLogModule } from '../event-log/event-log.module.js';
import { NotificationEventPublisher } from './notification-event-publisher.js';
import { NotificationOutboxService } from './notification-outbox.service.js';
import { OutboxRelayService } from './outbox-relay.service.js';

/**
 * Notification Service outbox (NEB-77).
 *
 * Owns `notification_outbox` only. Imports:
 * - RabbitMQModule.forRoot(): its own connection/publisher instance, matching
 *   how the consumer and event-log modules each own theirs.
 * - EventLogModule: EventLogService, to write the PUBLISH log row inside the
 *   same transaction that marks a row published.
 * - BrokerRuntimeModule: the availability gate (pause while the broker is down)
 *   and the metrics counters.
 *
 * NotificationEventPublisher lives here rather than in EventLogModule because it
 * now depends on the outbox store; keeping it in EventLogModule would make the
 * two modules import each other.
 */
@Module({
  imports: [RabbitMQModule.forRoot(), EventLogModule, BrokerRuntimeModule],
  providers: [
    NotificationOutboxService,
    OutboxRelayService,
    NotificationEventPublisher,
  ],
  exports: [
    NotificationOutboxService,
    OutboxRelayService,
    NotificationEventPublisher,
  ],
})
export class OutboxModule {}
