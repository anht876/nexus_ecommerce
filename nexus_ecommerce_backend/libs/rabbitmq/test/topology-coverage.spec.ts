import { describe, expect, it } from 'vitest';
import { SRS_EVENT_NAMES, buildRoutingKey } from '@nexus/event-bus';
import {
  ALL_EVENTS,
  CONSUMER_TOPOLOGY,
  LOG_ONLY_EVENTS,
} from '../src/index.js';

function boundRoutingKeys(): Set<string> {
  const keys = new Set<string>();
  for (const consumer of CONSUMER_TOPOLOGY) {
    if (consumer.queue.endsWith('.event-log')) continue;
    for (const key of consumer.routingKeys) {
      keys.add(key);
    }
  }
  return keys;
}

describe('event consumer coverage', () => {
  it('ALL_EVENTS derived from the registry equals the 64 SRS event names', () => {
    const derived = ALL_EVENTS.flatMap((group) => group.events);
    expect(derived).toHaveLength(64);
    expect([...derived].sort()).toEqual([...SRS_EVENT_NAMES].sort());
  });

  it('every SRS event is either bound to a consumer besides event-log, or log-only', () => {
    const consumedKeys = boundRoutingKeys();
    const logOnly = new Set(LOG_ONLY_EVENTS);

    for (const { domain, events } of ALL_EVENTS) {
      for (const event of events) {
        const key = buildRoutingKey(domain, event);
        if (logOnly.has(event)) {
          expect(consumedKeys.has(key), `${key} must not be bound`).toBe(false);
        } else {
          expect(
            consumedKeys.has(key),
            `${key} must be bound or log-only`,
          ).toBe(true);
        }
      }
    }

    // LOG_ONLY_EVENTS must only contain real SRS events.
    for (const name of LOG_ONLY_EVENTS) {
      expect(SRS_EVENT_NAMES, `${name} is not an SRS event`).toContain(name);
    }
  });

  it('every routing key in the topology belongs to the 64 SRS events', () => {
    const validKeys = new Set<string>();
    for (const { domain, events } of ALL_EVENTS) {
      for (const event of events) {
        validKeys.add(buildRoutingKey(domain, event));
      }
    }

    for (const consumer of CONSUMER_TOPOLOGY) {
      for (const key of consumer.routingKeys) {
        if (key === '#') {
          // The single catch-all event-log queue (NEB-72).
          expect(consumer.queue).toBe('notification-service.event-log');
          continue;
        }
        expect(validKeys.has(key), `unknown routing key ${key}`).toBe(true);
      }
    }
  });
});
