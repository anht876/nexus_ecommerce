import amqplib from 'amqplib';
import { defaultEventRegistry, type EventEnvelope } from '@nexus/event-bus';
import { RabbitMQConnection } from './rabbitmq.connection.js';
import { RabbitMQPublisher } from './publisher.service.js';
import {
  DLQ_ROUTING_KEY,
  RETRY_COUNT_HEADER,
  delayLabel,
  type RetryProfile,
} from './constants.js';
import {
  dlxExchange,
  retryExchange,
  type ConsumerTopology,
} from './topology.js';
import { declareTopology } from './topology-setup.js';
import type {
  MessageHandler,
  MessageIdempotency,
  MessageOutcome,
} from './interfaces.js';

export interface ConsumeOptions {
  /** Main queue name to consume from; retry/DLQ names derive from it. */
  queue: string;
  retryProfile: RetryProfile;
  prefetch: number;
  handler: MessageHandler;
  idempotency?: MessageIdempotency;
}

/**
 * Consumer base with manual ack, prefetch, idempotency hook, exponential
 * backoff retry via delay queues, and dead-lettering. Handlers only signal an
 * outcome; all broker routing (retry / DLQ) lives here.
 */
export class RabbitMQConsumer {
  private channel?: amqplib.Channel;
  private subscription?: ConsumeOptions;

  constructor(
    private readonly connection: RabbitMQConnection,
    private readonly publisher: RabbitMQPublisher,
  ) {
    // The consume channel dies with its connection; drop it so `resubscribe()`
    // (NEB-77 broker recovery) creates a new one instead of acking into a dead
    // channel. The typeof guard keeps plain object fakes in unit tests working.
    if (typeof connection.onDisconnect === 'function') {
      connection.onDisconnect(() => {
        this.channel = undefined;
      });
    }
  }

  async consume(options: ConsumeOptions): Promise<void> {
    this.subscription = options;
    await this.closeChannel();
    const channel = await this.connection.createChannel();
    this.channel = channel;
    await channel.prefetch(options.prefetch);
    await channel.consume(
      options.queue,
      (msg) => {
        void this.handleMessage(channel, options, msg);
      },
      { noAck: false },
    );
  }

  /** True once `consume()` registered a subscription that can be restored. */
  hasSubscription(): boolean {
    return this.subscription !== undefined;
  }

  /** Queue of the registered subscription, if any. */
  get subscribedQueue(): string | undefined {
    return this.subscription?.queue;
  }

  /**
   * Restores the subscription after a broker reconnect (NEB-77).
   *
   * Optionally re-declares the topology first: a broker that restarted without
   * its data volume, or a failed-over cluster, may have lost queues and
   * bindings, and `consume()` on a missing queue would fail. Declaration is
   * idempotent, so re-declaring an intact topology is a no-op.
   *
   * No message is lost by the reconnect itself: messages the old channel had
   * not acked are requeued by the broker when that channel dies, and messages
   * published while the broker was down never reached it (callers buffer them).
   *
   * Returns false when nothing was subscribed yet.
   */
  async resubscribe(
    options: {
      topology?: readonly ConsumerTopology[];
    } = {},
  ): Promise<boolean> {
    const subscription = this.subscription;
    if (!subscription) return false;
    if (options.topology) {
      const channel = await this.connection.createChannel();
      try {
        await declareTopology(channel, options.topology);
      } finally {
        await channel.close().catch(() => undefined);
      }
    }
    await this.consume(subscription);
    return true;
  }

  private async closeChannel(): Promise<void> {
    const channel = this.channel;
    this.channel = undefined;
    if (channel) await channel.close().catch(() => undefined);
  }

  async close(): Promise<void> {
    this.subscription = undefined;
    await this.closeChannel();
  }

  private async handleMessage(
    channel: amqplib.Channel,
    options: ConsumeOptions,
    msg: amqplib.ConsumeMessage | null,
  ): Promise<void> {
    if (!msg) return;

    let envelope: EventEnvelope;
    try {
      envelope = defaultEventRegistry.parseEvent(msg.content);
    } catch {
      // Unparseable / unknown contract -> poison, straight to DLQ.
      await this.deadLetter(options, msg, 'PARSE_FAILED').catch(
        () => undefined,
      );
      this.safeAck(channel, msg);
      return;
    }

    let outcome: MessageOutcome;
    try {
      outcome = await this.dispatch(options, envelope, msg);
    } catch {
      // Unexpected handler failure -> treat as transient and retry.
      outcome = 'retry';
    }

    if (outcome === 'ack') {
      this.safeAck(channel, msg);
      return;
    }
    if (outcome === 'retry') {
      await this.retry(options, msg).catch(() => undefined);
      this.safeAck(channel, msg);
      return;
    }
    await this.deadLetter(options, msg, 'HANDLER_REJECTED').catch(
      () => undefined,
    );
    this.safeAck(channel, msg);
  }

  private async dispatch(
    options: ConsumeOptions,
    envelope: EventEnvelope,
    msg: amqplib.ConsumeMessage,
  ): Promise<MessageOutcome> {
    if (options.idempotency) {
      if (await options.idempotency.isProcessed(envelope.eventId)) {
        return 'ack';
      }
    }
    const outcome = await options.handler(envelope, msg);
    if (outcome === 'ack' && options.idempotency) {
      await options.idempotency.markProcessed(envelope.eventId);
    }
    return outcome;
  }

  private currentRetryCount(msg: amqplib.ConsumeMessage): number {
    const raw = msg.properties.headers?.[RETRY_COUNT_HEADER];
    const value = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  private safeAck(channel: amqplib.Channel, msg: amqplib.ConsumeMessage): void {
    try {
      channel.ack(msg);
    } catch {
      // Channel is closing during graceful shutdown; acking is no longer possible.
    }
  }

  private async retry(
    options: ConsumeOptions,
    msg: amqplib.ConsumeMessage,
  ): Promise<void> {
    const retryCount = this.currentRetryCount(msg);
    const delays = options.retryProfile.delaysMs;
    if (retryCount >= delays.length) {
      await this.deadLetter(options, msg, 'EXHAUSTED');
      return;
    }
    const delayMs = delays[retryCount];
    await this.publisher.publish(
      retryExchange(options.queue),
      delayLabel(delayMs),
      msg.content,
      {
        headers: {
          ...msg.properties.headers,
          [RETRY_COUNT_HEADER]: retryCount + 1,
        },
      },
    );
  }

  private async deadLetter(
    options: ConsumeOptions,
    msg: amqplib.ConsumeMessage,
    reason: string,
  ): Promise<void> {
    await this.publisher.publish(
      dlxExchange(options.queue),
      DLQ_ROUTING_KEY,
      msg.content,
      {
        headers: {
          ...msg.properties.headers,
          'x-dead-letter-reason': reason,
        },
      },
    );
  }
}
