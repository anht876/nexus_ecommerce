import amqplib from 'amqplib';
import {
  DLQ_ROUTING_KEY,
  EXCHANGE_ALTERNATE,
  EXCHANGE_EVENTS,
  QUEUE_UNROUTED,
  delayLabel,
} from './constants.js';
import {
  CONSUMER_TOPOLOGY,
  dlxExchange,
  dlqQueue,
  retryExchange,
  retryQueue,
  type ConsumerTopology,
} from './topology.js';

/**
 * Declares the full Project Nexus topology idempotently. Safe to call on every
 * service startup and from the one-command setup script. Main queues and DLQs
 * are quorum queues; retry/delay queues are classic (queue-level TTL).
 */
export async function declareTopology(
  channel: amqplib.Channel,
  consumers: readonly ConsumerTopology[] = CONSUMER_TOPOLOGY,
): Promise<void> {
  // Main topic exchange + alternate exchange for unroutable messages.
  await channel.assertExchange(EXCHANGE_EVENTS, 'topic', {
    durable: true,
    alternateExchange: EXCHANGE_ALTERNATE,
  });
  await channel.assertExchange(EXCHANGE_ALTERNATE, 'fanout', { durable: true });
  await channel.assertQueue(QUEUE_UNROUTED, {
    durable: true,
    arguments: { 'x-queue-type': 'quorum' },
  });
  await channel.bindQueue(QUEUE_UNROUTED, EXCHANGE_ALTERNATE, '');

  for (const consumer of consumers) {
    // Main queue, dead-letters to the service DLX as a safety net.
    await channel.assertQueue(consumer.queue, {
      durable: true,
      arguments: {
        'x-queue-type': 'quorum',
        'x-dead-letter-exchange': dlxExchange(consumer.queue),
        'x-dead-letter-routing-key': DLQ_ROUTING_KEY,
      },
    });
    for (const routingKey of consumer.routingKeys) {
      await channel.bindQueue(consumer.queue, EXCHANGE_EVENTS, routingKey);
    }

    // Retry exchange -> fixed-TTL delay queues -> dead-letter back to main queue.
    await channel.assertExchange(retryExchange(consumer.queue), 'direct', {
      durable: true,
    });
    for (const delayMs of consumer.retryProfile.delaysMs) {
      const queue = retryQueue(consumer.queue, delayMs);
      await channel.assertQueue(queue, {
        durable: true,
        arguments: {
          'x-message-ttl': delayMs,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': consumer.queue,
        },
      });
      await channel.bindQueue(
        queue,
        retryExchange(consumer.queue),
        delayLabel(delayMs),
      );
    }

    // DLX -> DLQ.
    await channel.assertExchange(dlxExchange(consumer.queue), 'direct', {
      durable: true,
    });
    await channel.assertQueue(dlqQueue(consumer.queue), {
      durable: true,
      arguments: { 'x-queue-type': 'quorum' },
    });
    await channel.bindQueue(
      dlqQueue(consumer.queue),
      dlxExchange(consumer.queue),
      DLQ_ROUTING_KEY,
    );
  }
}
