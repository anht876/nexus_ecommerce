import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  ALL_EVENTS,
  CONSUMER_TOPOLOGY,
  DLQ_ROUTING_KEY,
  EXCHANGE_ALTERNATE,
  EXCHANGE_EVENTS,
  QUEUE_UNROUTED,
  delayLabel,
  dlqQueue,
  dlxExchange,
  retryExchange,
  retryQueue,
} from '../src/index.js';

/**
 * Drift guard for tools/setup-topology.cjs: the plain-CJS setup script cannot
 * import the TS topology, so it mirrors the data. This spec requires the
 * script (guarded by `require.main`, no broker connection happens) and
 * compares every declared list against libs/rabbitmq/src/topology.ts:
 * event names, exchanges, queues, bindings and retry queues.
 */
interface CjsConsumer {
  service: string;
  queue: string;
  routingKeys: string[];
  delaysMs: number[];
}

interface CjsTopology {
  EXCHANGE_EVENTS: string;
  EXCHANGE_ALTERNATE: string;
  QUEUE_UNROUTED: string;
  DLQ_ROUTING_KEY: string;
  ALL_EVENTS: Array<{ domain: string; events: string[] }>;
  CONSUMERS: CjsConsumer[];
  delayLabel: (ms: number) => string;
  retryExchange: (queue: string) => string;
  retryQueue: (queue: string, ms: number) => string;
  dlxExchange: (queue: string) => string;
  dlqQueue: (queue: string) => string;
}

const require = createRequire(import.meta.url);
const setup: CjsTopology = require('../../../tools/setup-topology.cjs');

function normalizeDomainEvents(
  groups: ReadonlyArray<{ domain: string; events: readonly string[] }>,
): Array<[string, string[]]> {
  return groups
    .map(
      (group) => [group.domain, [...group.events].sort()] as [string, string[]],
    )
    .sort((a, b) => a[0].localeCompare(b[0]));
}

describe('tools/setup-topology.cjs stays in sync with src/topology.ts', () => {
  it('should declare the same shared exchange and queue names', () => {
    expect(setup.EXCHANGE_EVENTS).toBe(EXCHANGE_EVENTS);
    expect(setup.EXCHANGE_ALTERNATE).toBe(EXCHANGE_ALTERNATE);
    expect(setup.QUEUE_UNROUTED).toBe(QUEUE_UNROUTED);
    expect(setup.DLQ_ROUTING_KEY).toBe(DLQ_ROUTING_KEY);
  });

  it('should declare the same event list per domain', () => {
    expect(normalizeDomainEvents(setup.ALL_EVENTS)).toEqual(
      normalizeDomainEvents(ALL_EVENTS),
    );
  });

  it('should declare the same consumer queues with the same bindings', () => {
    const cjsQueues = setup.CONSUMERS.map((consumer) => consumer.queue).sort();
    const tsQueues = CONSUMER_TOPOLOGY.map((consumer) => consumer.queue).sort();
    expect(cjsQueues).toEqual(tsQueues);

    for (const tsConsumer of CONSUMER_TOPOLOGY) {
      const cjsConsumer = setup.CONSUMERS.find(
        (consumer) => consumer.queue === tsConsumer.queue,
      );
      expect(cjsConsumer, `missing consumer ${tsConsumer.queue}`).toBeTruthy();
      expect(cjsConsumer!.service).toBe(tsConsumer.service);
      expect([...cjsConsumer!.routingKeys].sort()).toEqual(
        [...tsConsumer.routingKeys].sort(),
      );
      expect(cjsConsumer!.delaysMs).toEqual(tsConsumer.retryProfile.delaysMs);
    }
  });

  it('should build the same retry/DLQ resource names', () => {
    for (const consumer of setup.CONSUMERS) {
      expect(setup.retryExchange(consumer.queue)).toBe(
        retryExchange(consumer.queue),
      );
      expect(setup.dlxExchange(consumer.queue)).toBe(
        dlxExchange(consumer.queue),
      );
      expect(setup.dlqQueue(consumer.queue)).toBe(dlqQueue(consumer.queue));
      for (const ms of consumer.delaysMs) {
        expect(setup.delayLabel(ms)).toBe(delayLabel(ms));
        expect(setup.retryQueue(consumer.queue, ms)).toBe(
          retryQueue(consumer.queue, ms),
        );
      }
    }
  });
});
