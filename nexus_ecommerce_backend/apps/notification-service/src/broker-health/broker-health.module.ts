import { Module } from '@nestjs/common';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { NotificationConsumerModule } from '../consumer/consumer.module.js';
import { EventLogModule } from '../event-log/event-log.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { BrokerHealthController } from './broker-health.controller.js';
import { BrokerHealthStateRepository } from './broker-health-state.repository.js';
import { BrokerHealthService } from './broker-health.service.js';
import { BrokerRuntimeModule } from './broker-runtime.module.js';

/**
 * Broker health monitoring and recovery (NEB-77).
 *
 * Imports its OWN RabbitMQModule.forRoot() instance: the health probe, the
 * topology re-declaration and the DLQ depth measurement run on a dedicated
 * connection, so a wedged consumer connection can never make the broker look
 * unhealthy (or hide a real outage).
 *
 * Dependencies are one-directional — BrokerRuntimeModule (gate + metrics) has no
 * imports, OutboxModule needs the gate and EventLogService, and this module needs
 * the outbox to record the two broker-health events plus both consumer services
 * to resubscribe them on recovery. Nothing here is imported by the outbox or the
 * runtime module, so there is no cycle.
 */
@Module({
  imports: [
    RabbitMQModule.forRoot(),
    BrokerRuntimeModule,
    OutboxModule,
    NotificationConsumerModule,
    EventLogModule,
  ],
  controllers: [BrokerHealthController],
  providers: [BrokerHealthStateRepository, BrokerHealthService],
  exports: [BrokerHealthService, BrokerHealthStateRepository],
})
export class BrokerHealthModule {}
