import type amqplib from 'amqplib';
import type { RabbitMQConnection } from './rabbitmq.connection.js';

/**
 * Queue introspection helpers (NEB-77 DLQ-depth metric and DLQ CLI).
 *
 * `checkQueue` closes the channel when the queue does not exist (AMQP 404), so
 * every call uses its own short-lived channel and never reuses a caller's one.
 */

export interface QueueDepth {
  readonly queue: string;
  /** Ready messages, or null when the queue does not exist / is unreachable. */
  readonly messageCount: number | null;
  readonly consumerCount: number | null;
  readonly exists: boolean;
}

export async function getQueueDepth(
  connection: Pick<RabbitMQConnection, 'createChannel'>,
  queue: string,
): Promise<QueueDepth> {
  let channel: amqplib.Channel | undefined;
  try {
    channel = await connection.createChannel();
    const info = await channel.checkQueue(queue);
    return {
      queue,
      messageCount: info.messageCount,
      consumerCount: info.consumerCount,
      exists: true,
    };
  } catch {
    return { queue, messageCount: null, consumerCount: null, exists: false };
  } finally {
    if (channel) await channel.close().catch(() => undefined);
  }
}

/** Depths of several queues, e.g. every DLQ of a service. */
export async function getQueueDepths(
  connection: Pick<RabbitMQConnection, 'createChannel'>,
  queues: readonly string[],
): Promise<QueueDepth[]> {
  const depths: QueueDepth[] = [];
  for (const queue of queues) {
    depths.push(await getQueueDepth(connection, queue));
  }
  return depths;
}
