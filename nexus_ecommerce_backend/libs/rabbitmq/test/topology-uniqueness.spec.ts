import { describe, expect, it } from 'vitest';
import {
  CONSUMER_TOPOLOGY,
  EXCHANGE_ALTERNATE,
  EXCHANGE_EVENTS,
  QUEUE_UNROUTED,
  dlqQueue,
  dlxExchange,
  retryExchange,
  retryQueue,
} from '../src/index.js';

describe('topology name uniqueness', () => {
  it('should declare unique queue and exchange names across all consumers', () => {
    const queueNames: string[] = [QUEUE_UNROUTED];
    const exchangeNames: string[] = [EXCHANGE_EVENTS, EXCHANGE_ALTERNATE];

    for (const consumer of CONSUMER_TOPOLOGY) {
      queueNames.push(consumer.queue);
      queueNames.push(dlqQueue(consumer.queue));
      exchangeNames.push(retryExchange(consumer.queue));
      exchangeNames.push(dlxExchange(consumer.queue));
      for (const delayMs of consumer.retryProfile.delaysMs) {
        queueNames.push(retryQueue(consumer.queue, delayMs));
      }
    }

    expect(new Set(queueNames).size).toBe(queueNames.length);
    expect(new Set(exchangeNames).size).toBe(exchangeNames.length);
  });

  it('should map each retry queue to exactly one dead-letter-routing-key', () => {
    const retryQueueToSource = new Map<string, string>();

    for (const consumer of CONSUMER_TOPOLOGY) {
      for (const delayMs of consumer.retryProfile.delaysMs) {
        const retryQueueName = retryQueue(consumer.queue, delayMs);
        const sourceQueue = consumer.queue;
        if (retryQueueToSource.has(retryQueueName)) {
          expect(retryQueueToSource.get(retryQueueName)).toBe(sourceQueue);
        } else {
          retryQueueToSource.set(retryQueueName, sourceQueue);
        }
      }
    }

    const totalRetryQueues = CONSUMER_TOPOLOGY.reduce(
      (sum, consumer) => sum + consumer.retryProfile.delaysMs.length,
      0,
    );
    expect(retryQueueToSource.size).toBe(totalRetryQueues);
  });
});
