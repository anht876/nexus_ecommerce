import { Module } from '@nestjs/common';
import { DefaultBrokerAvailabilityGate } from '@nexus/rabbitmq';
import { BrokerMetricsService } from './broker-metrics.service.js';

/**
 * Injection token of the single broker-availability gate of this service.
 *
 * One instance for the whole process: every broker-dependent component (outbox
 * relay, health-event publisher, future relays) pauses and resumes together, so
 * they can never disagree about whether RabbitMQ is usable. The gate is exported
 * from the shared library so the future cross-service outbox relay (NEB-63) can
 * integrate with the same contract.
 */
export const BROKER_AVAILABILITY_GATE = 'BROKER_AVAILABILITY_GATE';

/**
 * Low-level runtime providers (NEB-77): the availability gate and the metrics
 * counters. This module must stay free of any dependency on the outbox or the
 * health monitor so both can import it without creating a cycle.
 */
@Module({
  providers: [
    {
      provide: BROKER_AVAILABILITY_GATE,
      // Optimistic start: the broker is assumed usable until the first health
      // probe proves otherwise. A publish attempted before that simply fails
      // and its outbox row stays PENDING, so nothing is lost.
      useFactory: () => new DefaultBrokerAvailabilityGate(true),
    },
    BrokerMetricsService,
  ],
  exports: [BROKER_AVAILABILITY_GATE, BrokerMetricsService],
})
export class BrokerRuntimeModule {}
