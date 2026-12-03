import amqplib from 'amqplib';
import { RabbitMQConnection } from './rabbitmq.connection.js';

/**
 * Publisher with publisher confirms. Messages are persistent by default. The
 * confirm channel is reused across publishes.
 */
export class RabbitMQPublisher {
  private channel?: amqplib.ConfirmChannel;

  constructor(private readonly connection: RabbitMQConnection) {
    // A cached confirm channel dies with its connection. Drop the reference on
    // disconnect so the next publish creates a fresh channel on the (possibly
    // reconnected) connection instead of failing forever (NEB-77).
    // The typeof guard keeps plain object fakes in unit tests working.
    if (typeof connection.onDisconnect === 'function') {
      connection.onDisconnect(() => {
        this.channel = undefined;
      });
    }
  }

  async publish(
    exchange: string,
    routingKey: string,
    content: Buffer | Record<string, unknown>,
    options: amqplib.Options.Publish = {},
  ): Promise<void> {
    const channel = await this.getChannel();
    const buffer = Buffer.isBuffer(content)
      ? content
      : Buffer.from(JSON.stringify(content), 'utf8');

    channel.publish(exchange, routingKey, buffer, {
      persistent: true,
      contentType: 'application/json',
      ...options,
    });
    // Await broker acknowledgement (publisher confirm) before returning.
    await channel.waitForConfirms();
  }

  private async getChannel(): Promise<amqplib.ConfirmChannel> {
    if (!this.channel) {
      this.channel = await this.connection.createConfirmChannel();
    }
    return this.channel;
  }
}
