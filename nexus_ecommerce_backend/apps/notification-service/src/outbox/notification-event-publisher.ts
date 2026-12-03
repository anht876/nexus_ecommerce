import { Injectable, Logger } from '@nestjs/common';
import type { EventEnvelope } from '@nexus/event-bus';
import type { EntityManager } from 'typeorm';
import { NotificationOutboxService } from './notification-outbox.service.js';

/**
 * Publisher entry point of the Notification Service (NEB-72, outbox-first since
 * NEB-77).
 *
 * Every event this service emits goes through here. It does NOT touch RabbitMQ:
 * the envelope is written to `notification_outbox` and the relay
 * (`OutboxRelayService`) publishes it once the broker is confirmed available,
 * in the order the rows were created.
 *
 * Why outbox-first:
 * - CLAUDE.md outbox rule: the event is written in the SAME database transaction
 *   as the state change that caused it, so a committed change always has its
 *   event queued and a rolled-back change never emits one. Pass the caller's
 *   `EntityManager` to get that atomicity.
 * - Broker outage: an event produced while RabbitMQ is down is durable instead
 *   of lost, and needs no in-memory buffer that a restart would drop.
 * - `event_logs` PUBLISH rows are written by the relay when RabbitMQ CONFIRMS
 *   the publish, not at enqueue time, so the log never claims a delivery that
 *   did not happen.
 *
 * The routing-key domain is resolved from the registered event definition (see
 * `event-domain.ts`), never passed in by the caller.
 */
@Injectable()
export class NotificationEventPublisher {
  private readonly logger = new Logger(NotificationEventPublisher.name);

  constructor(private readonly outbox: NotificationOutboxService) {}

  /**
   * Queues one envelope for publication.
   *
   * @param manager transaction the enqueue must be atomic with; omit only when
   *   the caller has no surrounding state change (the broker-health events).
   */
  async publish(
    envelope: EventEnvelope,
    manager?: EntityManager,
  ): Promise<{ enqueued: boolean }> {
    const result = await this.outbox.enqueue(envelope, manager);
    if (result.enqueued) {
      this.logger.log(
        `Event queued in outbox eventId=${envelope.eventId} eventType=${envelope.eventType} eventVersion=${envelope.eventVersion} traceId=${envelope.traceId}`,
      );
    } else {
      // Idempotent re-enqueue (e.g. a restart during an outage reusing the same
      // per-outage eventId): the event is already queued or already published.
      this.logger.debug(
        `Event already in outbox, skipped eventId=${envelope.eventId} eventType=${envelope.eventType}`,
      );
    }
    return result;
  }
}
