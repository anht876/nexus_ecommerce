import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel } from 'amqplib';
import { EXCHANGE_ALTERNATE, EXCHANGE_EVENTS } from '@nexus/rabbitmq';

const EXCHANGE_NAME = EXCHANGE_EVENTS;
const EXCHANGE_TYPE = 'topic';

@Injectable()
export class RabbitmqClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitmqClient.name);
  private readonly url: string;
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private connecting: Promise<void> | null = null;
  private shuttingDown = false;

  constructor(config: ConfigService) {
    this.url = config.get<string>('RABBITMQ_URL') ?? 'amqp://localhost:5672';
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.connect();
      this.logger.log(`RabbitMQ connected (${EXCHANGE_NAME})`);
    } catch (error) {
      this.logger.warn(
        `Initial RabbitMQ connection failed; the outbox publisher will retry on next tick: ${
          (error as Error).message
        }`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    await this.close();
  }

  isReady(): boolean {
    return this.channel !== null && !this.shuttingDown;
  }

  async connect(): Promise<void> {
    if (this.channel) return;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      const connection = await amqp.connect(this.url);
      connection.on('error', (err: Error) =>
        this.logger.warn(`RabbitMQ connection error: ${err.message}`),
      );
      connection.on('close', () => {
        if (this.shuttingDown) return;
        this.logger.warn(
          'RabbitMQ connection closed; will reconnect on demand.',
        );
        this.connection = null;
        this.channel = null;
      });

      const channel = await connection.createConfirmChannel();
      channel.on('error', (err: Error) =>
        this.logger.warn(`RabbitMQ channel error: ${err.message}`),
      );
      channel.on('close', () => {
        this.channel = null;
      });

      await channel.assertExchange(EXCHANGE_NAME, EXCHANGE_TYPE, {
        durable: true,
        autoDelete: false,
        alternateExchange: EXCHANGE_ALTERNATE,
      });

      this.connection = connection;
      this.channel = channel;
    })();

    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  /**
   * Publish a message with publisher confirm. Resolves only after RabbitMQ
   * has acknowledged the persistent delivery, so the caller can safely mark
   * the outbox row published.
   */
  async publish(params: {
    routingKey: string;
    body: Buffer;
    eventId: string;
    eventType: string;
  }): Promise<void> {
    if (this.shuttingDown) {
      throw new ServiceUnavailableException(
        'RabbitMQ client is shutting down.',
      );
    }
    if (!this.channel) await this.connect();
    const channel = this.channel;
    if (!channel) {
      throw new ServiceUnavailableException(
        'RabbitMQ channel is unavailable. Configure RABBITMQ_URL and ensure the broker is reachable.',
      );
    }

    await new Promise<void>((resolve, reject) => {
      try {
        channel.publish(
          EXCHANGE_NAME,
          params.routingKey,
          params.body,
          {
            persistent: true,
            contentType: 'application/json',
            messageId: params.eventId,
            type: params.eventType,
            timestamp: Math.floor(Date.now() / 1000),
            appId: 'catalog-service',
          },
          (err) => (err ? reject(err) : resolve()),
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  private async close(): Promise<void> {
    const channel = this.channel;
    const connection = this.connection;
    this.channel = null;
    this.connection = null;
    try {
      if (channel) await channel.close();
    } catch {
      /* ignore close errors during shutdown */
    }
    try {
      if (connection) await connection.close();
    } catch {
      /* ignore close errors during shutdown */
    }
  }
}
