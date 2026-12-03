import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import {
  DEFAULT_RETRY_PROFILE,
  RabbitMQConnection,
  RabbitMQConsumer,
  declareTopology,
  loadRabbitMQConfig,
  type ConsumerTopology,
  type MessageOutcome,
} from '@nexus/rabbitmq';
import {
  classifyEventLogError,
  describePersistError,
} from './event-log-error.js';
import { EventLogService } from './event-log.service.js';
import { NOTIFICATION_EVENT_LOG_QUEUE } from './event-log.constants.js';

/**
 * Dedicated consumer of the event-log catch-all queue
 * `notification-service.event-log` (NEB-14 topology, binding `#`).
 *
 * - Runs on its OWN RabbitMQConsumer instance (own module import of
 *   RabbitMQModule.forRoot), completely independent from the business
 *   consumer and from NOTIFICATION_CONSUMER_ENABLED: the event log is
 *   always on ("chay khong can nguoi dung tac dong").
 * - Persistence failures are NEVER acked-and-dropped: transient DB errors
 *   return 'retry' and permanent data errors return 'deadletter', both
 *   routed by the shared consumer base to this queue's own retry/DLQ
 *   resources (named per source queue in the topology).
 * - Idempotent by envelope eventId through UNIQUE (event_id, action).
 * - Parse/version validation happens in the shared RabbitMQConsumer before
 *   dispatch; unparseable or unknown-contract messages are dead-lettered
 *   there and never reach this handler.
 */
@Injectable()
export class EventLogConsumerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(EventLogConsumerService.name);
  private consuming = false;

  constructor(
    private readonly config: ConfigService,
    private readonly consumer: RabbitMQConsumer,
    private readonly connection: RabbitMQConnection,
    private readonly eventLogs: EventLogService,
  ) {}

  get queue(): string {
    return (
      this.config.get<string>('EVENT_LOG_QUEUE') || NOTIFICATION_EVENT_LOG_QUEUE
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.start();
  }

  /**
   * Restores this consumer after a broker reconnect (NEB-77). Identical to the
   * bootstrap path: the topology is declared again (idempotent) before
   * subscribing, so a broker that lost its queues still gets a working catch-all
   * consumer, and unacked messages requeued by the broker are logged.
   */
  async resubscribe(): Promise<boolean> {
    const restored = await this.start();
    if (restored) {
      this.logger.log(
        `Event-log consumer resubscribed to queue "${this.queue}" after broker recovery.`,
      );
    }
    return restored;
  }

  private async start(): Promise<boolean> {
    try {
      // Guarantee the queue exists with its catch-all binding and its own
      // retry/DLQ resources before consuming. This uses the declarative
      // topology helper from @nexus/rabbitmq (idempotent asserts), so an
      // EVENT_LOG_QUEUE override can never point at an undeclared queue and
      // per-run test queues get the same topology as production.
      const topologyChannel = await this.connection.createChannel();
      try {
        await declareTopology(topologyChannel, [this.topologyEntry()]);
      } finally {
        await topologyChannel.close().catch(() => undefined);
      }

      await this.consumer.consume({
        queue: this.queue,
        retryProfile: DEFAULT_RETRY_PROFILE,
        prefetch: loadRabbitMQConfig().prefetch,
        handler: (envelope) => this.dispatch(envelope),
      });
      this.consuming = true;
      this.logger.log(
        `Event-log consumer listening on queue "${this.queue}" (retry profile "${DEFAULT_RETRY_PROFILE.name}").`,
      );
      return true;
    } catch (error) {
      // Broker outage must not take the service down: the HTTP side keeps
      // running and BrokerHealthService (NEB-77) restores the subscription once
      // the broker is confirmed back.
      this.logger.error(
        `Failed to start event-log consumer for queue "${this.queue}": ${describeError(error)}`,
      );
      return false;
    }
  }

  private topologyEntry(): ConsumerTopology {
    return {
      service: 'notification-service',
      queue: this.queue,
      routingKeys: ['#'],
      retryProfile: DEFAULT_RETRY_PROFILE,
      note: 'NEB-72: nhan tat ca event.',
    };
  }

  /**
   * Persists one validated envelope as a RECEIVE log row. Exported for
   * tests; the shared RabbitMQConsumer owns ack/retry/DLQ mechanics.
   */
  async dispatch(envelope: EventEnvelope): Promise<MessageOutcome> {
    const logContext = `eventId=${envelope.eventId} eventType=${envelope.eventType} producer=${envelope.producer} traceId=${envelope.traceId}`;
    try {
      const { created } = await this.eventLogs.recordReceive(envelope);
      if (created) {
        this.logger.debug(`Event log recorded. ${logContext}`);
      } else {
        this.logger.debug(`Duplicate event log skipped. ${logContext}`);
      }
      return 'ack';
    } catch (error) {
      const outcome = classifyEventLogError(error);
      // Sanitized description: raw database errors may embed statement
      // parameters and are never written to application logs.
      const detail = describePersistError(error);
      if (outcome === 'deadletter') {
        this.logger.error(
          `Permanent event-log persistence failure; dead-lettering. ${logContext} error=${detail}`,
        );
      } else {
        this.logger.warn(
          `Transient event-log persistence failure; retrying. ${logContext} error=${detail}`,
        );
      }
      // Never ack here: the shared consumer routes to this queue's retry or
      // DLQ resources, so the log is not lost.
      return outcome;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.consuming) {
      this.consuming = false;
      await this.consumer.close().catch(() => undefined);
    }
    // Close even when consume() failed at bootstrap: the lazy connection may
    // already be open. This connection belongs to this module only.
    await this.connection.close().catch(() => undefined);
    this.logger.log(`Event-log consumer stopped for queue "${this.queue}".`);
  }
}

/** Error description for logs; payloads are never logged (masking rules). */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
