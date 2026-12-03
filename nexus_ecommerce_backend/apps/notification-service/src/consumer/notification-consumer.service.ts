import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import {
  CONSUMER_TOPOLOGY,
  DEFAULT_RETRY_PROFILE,
  RabbitMQConnection,
  RabbitMQConsumer,
  declareTopology,
  loadRabbitMQConfig,
  type ConsumeOptions,
  type ConsumerTopology,
  type MessageOutcome,
} from '@nexus/rabbitmq';
import { classifyHandlerError } from './error-classifier.js';
import type { NotificationPostCommitHook } from './event-handler.interface.js';
import { NotificationHandlerRegistry } from './handler-registry.js';
import { ProcessedMessagesRepository } from './processed-messages.repository.js';

/** Main queue of this service, declared in the @nexus/rabbitmq topology. */
export const NOTIFICATION_EVENTS_QUEUE = 'notification-service.events';

/**
 * Topology entry of the business consumer, honouring a NOTIFICATION_QUEUE
 * override (used by integration tests for per-run queue names). Routing keys and
 * the retry profile always come from the declarative topology in
 * `@nexus/rabbitmq`, so an override can never change what the queue binds to.
 */
export function notificationEventsTopology(
  queue: string,
): readonly ConsumerTopology[] {
  const declared = CONSUMER_TOPOLOGY.find(
    (entry) => entry.queue === NOTIFICATION_EVENTS_QUEUE,
  );
  if (!declared) {
    // Cannot happen: the queue above is part of the shipped topology. Fail loudly
    // rather than silently declaring a queue with no bindings.
    throw new Error(
      `Topology entry for "${NOTIFICATION_EVENTS_QUEUE}" is missing from CONSUMER_TOPOLOGY.`,
    );
  }
  return [{ ...declared, queue }];
}

/**
 * RabbitMQ consumer of the Notification Service (NEB-71).
 *
 * - Gated by NOTIFICATION_CONSUMER_ENABLED (default false): while no business
 *   handlers exist (rules arrive in NEB-73), events stay queued on the broker
 *   instead of being acked and dropped.
 * - Parse/version validation is done by the shared RabbitMQConsumer using the
 *   Event Registry (NEB-13); unparseable or unknown-contract messages are
 *   dead-lettered there before reaching this service.
 * - Idempotent by envelope eventId via processed_messages, claimed in the same
 *   transaction as the handler's side effects.
 * - Handler failures are classified: permanent -> DLQ, transient -> retry.
 * - Failures here never propagate to other services: everything is caught,
 *   the process keeps serving, and problem messages end up in this service's
 *   own retry/DLQ queues (SRS: notification must not fail orders).
 */
@Injectable()
export class NotificationConsumerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationConsumerService.name);
  private consuming = false;

  constructor(
    private readonly config: ConfigService,
    private readonly consumer: RabbitMQConsumer,
    private readonly connection: RabbitMQConnection,
    private readonly registry: NotificationHandlerRegistry,
    private readonly processedMessages: ProcessedMessagesRepository,
  ) {}

  get queue(): string {
    return (
      this.config.get<string>('NOTIFICATION_QUEUE') || NOTIFICATION_EVENTS_QUEUE
    );
  }

  isEnabled(): boolean {
    return this.config.get<string>('NOTIFICATION_CONSUMER_ENABLED') === 'true';
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.isEnabled()) {
      this.logger.log(
        'Consumer disabled (NOTIFICATION_CONSUMER_ENABLED != "true"); events remain queued on the broker.',
      );
      return;
    }
    try {
      await this.consumer.consume(this.consumeOptions());
      this.consuming = true;
      this.logger.log(
        `Consuming queue "${this.queue}" (prefetch ${loadRabbitMQConfig().prefetch}, retry profile "${DEFAULT_RETRY_PROFILE.name}").`,
      );
    } catch (error) {
      // Broker outage must not take the service down: the HTTP side keeps
      // running and BrokerHealthService (NEB-77) restores the subscription once
      // the broker is confirmed back.
      this.logger.error(
        `Failed to start consumer for queue "${this.queue}": ${describeError(error)}`,
      );
    }
  }

  private consumeOptions(): ConsumeOptions {
    return {
      queue: this.queue,
      retryProfile: DEFAULT_RETRY_PROFILE,
      prefetch: loadRabbitMQConfig().prefetch,
      handler: (envelope) => this.dispatch(envelope),
    };
  }

  /**
   * Restores this consumer after a broker reconnect (NEB-77).
   *
   * Re-declares the topology first — a broker that restarted without its data
   * volume, or a failed-over node, may have lost the queue and its bindings —
   * then subscribes again. Messages the dead channel had not acked were requeued
   * by the broker, and messages produced while the broker was down never reached
   * it (they wait in `notification_outbox`), so nothing is lost.
   *
   * Returns false when the consumer is disabled or the restore failed; the
   * caller (BrokerHealthService) logs and retries on the next confirmed check.
   */
  async resubscribe(): Promise<boolean> {
    if (!this.isEnabled()) {
      this.logger.debug(
        'Consumer disabled; nothing to resubscribe after broker recovery.',
      );
      return false;
    }
    try {
      const restored = this.consumer.hasSubscription()
        ? await this.consumer.resubscribe({
            topology: notificationEventsTopology(this.queue),
          })
        : await this.declareAndConsume();
      if (restored) {
        this.consuming = true;
        this.logger.log(
          `Consumer resubscribed to queue "${this.queue}" after broker recovery.`,
        );
      }
      return restored;
    } catch (error) {
      this.logger.error(
        `Failed to resubscribe consumer for queue "${this.queue}": ${describeError(error)}`,
      );
      return false;
    }
  }

  /** Bootstrap never subscribed (broker was down): declare, then consume. */
  private async declareAndConsume(): Promise<boolean> {
    const channel = await this.connection.createChannel();
    try {
      await declareTopology(channel, notificationEventsTopology(this.queue));
    } finally {
      await channel.close().catch(() => undefined);
    }
    await this.consumer.consume(this.consumeOptions());
    return true;
  }

  /**
   * Dispatches one validated envelope to the registered handler. Exported for
   * tests; the shared RabbitMQConsumer owns ack/retry/DLQ mechanics.
   */
  async dispatch(envelope: EventEnvelope): Promise<MessageOutcome> {
    const logContext = `eventId=${envelope.eventId} eventType=${envelope.eventType} eventVersion=${envelope.eventVersion} producer=${envelope.producer} traceId=${envelope.traceId}`;

    const handler = this.registry.get(envelope.eventType);
    if (!handler) {
      // Never ack-and-drop: dead-lettering preserves the message so it can be
      // replayed (NEB-77) once a handler exists.
      this.logger.warn(
        `No handler registered for eventType "${envelope.eventType}"; dead-lettering to preserve the message. ${logContext}`,
      );
      return 'deadletter';
    }

    try {
      const postCommitHooks: NotificationPostCommitHook[] = [];
      const { duplicate } = await this.processedMessages.runOnce(
        envelope.eventId,
        this.queue,
        { eventType: envelope.eventType, traceId: envelope.traceId },
        (manager) => handler.handle({ envelope, manager, postCommitHooks }),
      );
      if (duplicate) {
        this.logger.debug(`Duplicate event skipped. ${logContext}`);
      } else {
        this.logger.log(`Event handled. ${logContext}`);
        // NEB-73: post-commit hooks (channel dispatch) run only after the
        // claim transaction committed and only for non-duplicate events. A
        // hook failure never changes the ack: the event's state change is
        // durable, created notifications stay PENDING and NEB-77 owns their
        // retry. No hook may run before commit — dispatch must never observe
        // uncommitted rows or hold the transaction during network I/O.
        for (const hook of postCommitHooks) {
          try {
            await hook();
          } catch (error) {
            this.logger.error(
              `Post-commit hook failed (event stays acked). ${logContext} error=${describeError(error)}`,
            );
          }
        }
      }
      return 'ack';
    } catch (error) {
      const outcome = classifyHandlerError(error);
      const detail = describeError(error);
      if (outcome === 'deadletter') {
        this.logger.error(
          `Permanent handler failure; dead-lettering. ${logContext} error=${detail}`,
        );
      } else {
        this.logger.warn(
          `Transient handler failure; retrying. ${logContext} error=${detail}`,
        );
      }
      return outcome;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.consuming) return;
    this.consuming = false;
    // Graceful shutdown: stop deliveries, then release channels/connection.
    await this.consumer.close();
    await this.connection.close();
    this.logger.log(`Consumer stopped for queue "${this.queue}".`);
  }
}

/** Error description for logs; payloads are never logged (masking rules). */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
