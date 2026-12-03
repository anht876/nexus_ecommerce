import { describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@nexus/event-bus';
import type { EntityManager } from 'typeorm';
import { NotificationEventPublisher } from './notification-event-publisher.js';
import {
  EventDomainUnresolvedError,
  resolveEventDomain,
} from './event-domain.js';
import type { NotificationOutboxService } from './notification-outbox.service.js';

function envelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
    eventType: 'NotificationSent',
    eventVersion: 1,
    producer: 'notification-service',
    timestamp: '2026-11-01T08:00:00.000Z',
    traceId: 'trace-1',
    payload: { notificationId: 'N-1' },
    ...overrides,
  } as EventEnvelope;
}

function build(enqueued = true) {
  const enqueue = vi.fn(async () => ({ enqueued }));
  const outbox = { enqueue } as unknown as NotificationOutboxService;
  return { wrapper: new NotificationEventPublisher(outbox), enqueue };
}

/**
 * NEB-77: the publisher is outbox-first, so these tests assert the enqueue
 * contract. The actual RabbitMQ publish and the event_logs PUBLISH row are the
 * relay's job (see outbox-relay.service.spec.ts).
 */
describe('NotificationEventPublisher (outbox-first)', () => {
  it('queues the envelope in the outbox instead of publishing it directly', async () => {
    const { wrapper, enqueue } = build();
    const message = envelope();

    await expect(wrapper.publish(message)).resolves.toEqual({ enqueued: true });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0][0]).toBe(message);
    // No transaction supplied by the caller -> no manager argument.
    expect(enqueue.mock.calls[0][1]).toBeUndefined();
  });

  it('passes the caller transaction through so the event commits with the state change', async () => {
    const { wrapper, enqueue } = build();
    const manager = { query: vi.fn() } as unknown as EntityManager;

    await wrapper.publish(envelope(), manager);
    expect(enqueue.mock.calls[0][1]).toBe(manager);
  });

  it('reports a duplicate enqueue without failing (restart-safe)', async () => {
    const { wrapper } = build(false);
    await expect(wrapper.publish(envelope())).resolves.toEqual({
      enqueued: false,
    });
  });

  it('propagates an outbox write failure so the caller transaction rolls back', async () => {
    const enqueue = vi.fn(async () => {
      throw new Error('db down');
    });
    const wrapper = new NotificationEventPublisher({
      enqueue,
    } as unknown as NotificationOutboxService);
    await expect(wrapper.publish(envelope())).rejects.toThrow('db down');
  });
});

describe('resolveEventDomain (NEB-77)', () => {
  it('derives the domain from the event DEFINITION, not from a producer name', () => {
    // identity-service produces UserRegistered but its routing domain is user.
    expect(resolveEventDomain('UserRegistered', 1)).toBe('user');
    // System events are registered with the any-service marker -> system.
    expect(resolveEventDomain('MessageBrokerUnavailable', 1)).toBe('system');
    expect(resolveEventDomain('MessageBrokerRecovered', 1)).toBe('system');
    expect(resolveEventDomain('NotificationSent', 1)).toBe('notification');
    expect(resolveEventDomain('OrderPaid', 1)).toBe('commerce');
  });

  it('throws a permanent error for an event that is not registered', () => {
    expect(() => resolveEventDomain('NotARealEvent', 1)).toThrow(
      EventDomainUnresolvedError,
    );
    expect(() => resolveEventDomain('OrderPaid', 99)).toThrow(
      EventDomainUnresolvedError,
    );
  });
});
