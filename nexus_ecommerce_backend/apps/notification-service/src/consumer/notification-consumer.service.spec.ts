import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import type { RabbitMQConnection, RabbitMQConsumer } from '@nexus/rabbitmq';
import { DEFAULT_RETRY_PROFILE } from '@nexus/rabbitmq';
import type { NotificationEventHandler } from './event-handler.interface.js';
import { NotificationHandlerRegistry } from './handler-registry.js';
import {
  NOTIFICATION_EVENTS_QUEUE,
  NotificationConsumerService,
} from './notification-consumer.service.js';
import { NotificationPermanentError } from './error-classifier.js';
import type { ProcessedMessagesRepository } from './processed-messages.repository.js';

function envelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
    eventType: 'OrderPaid',
    eventVersion: 1,
    producer: 'commerce-service',
    timestamp: '2026-10-18T08:00:00.000Z',
    traceId: 'trace-1',
    payload: { orderId: 'ORD-1' },
    ...overrides,
  } as EventEnvelope;
}

interface Harness {
  service: NotificationConsumerService;
  consume: ReturnType<typeof vi.fn>;
  consumerClose: ReturnType<typeof vi.fn>;
  connectionClose: ReturnType<typeof vi.fn>;
  runOnce: ReturnType<typeof vi.fn>;
}

function build(
  env: Record<string, string>,
  handlers: NotificationEventHandler[] = [],
): Harness {
  const config = {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
  const consume = vi.fn(async () => undefined);
  const consumerClose = vi.fn(async () => undefined);
  const connectionClose = vi.fn(async () => undefined);
  const consumer = {
    consume,
    close: consumerClose,
  } as unknown as RabbitMQConsumer;
  const connection = {
    close: connectionClose,
  } as unknown as RabbitMQConnection;
  // Default fake: claims the message and runs the work, like the real
  // repository does inside its transaction.
  const runOnce = vi.fn(
    async (
      _messageId: string,
      _consumerName: string,
      _meta: unknown,
      work: (manager: unknown) => Promise<unknown>,
    ) => {
      await work({});
      return { duplicate: false };
    },
  );
  const processedMessages = {
    runOnce,
  } as unknown as ProcessedMessagesRepository;
  const service = new NotificationConsumerService(
    config,
    consumer,
    connection,
    new NotificationHandlerRegistry(handlers),
    processedMessages,
  );
  return { service, consume, consumerClose, connectionClose, runOnce };
}

const orderPaidHandler: NotificationEventHandler = {
  eventType: 'OrderPaid',
  handle: vi.fn(async () => undefined),
};

describe('NotificationConsumerService bootstrap/shutdown', () => {
  it('stays idle while NOTIFICATION_CONSUMER_ENABLED is not "true"', async () => {
    const h = build({});
    await h.service.onApplicationBootstrap();
    expect(h.consume).not.toHaveBeenCalled();
    expect(h.service.isEnabled()).toBe(false);
  });

  it('consumes the configured queue with prefetch and the default retry profile', async () => {
    const h = build({
      NOTIFICATION_CONSUMER_ENABLED: 'true',
      NOTIFICATION_QUEUE: 'notification-test.events',
    });
    await h.service.onApplicationBootstrap();

    expect(h.service.isEnabled()).toBe(true);
    expect(h.service.queue).toBe('notification-test.events');
    expect(h.consume).toHaveBeenCalledTimes(1);
    const options = h.consume.mock.calls[0][0];
    expect(options.queue).toBe('notification-test.events');
    expect(options.retryProfile).toBe(DEFAULT_RETRY_PROFILE);
    expect(options.prefetch).toBeGreaterThan(0);
    expect(typeof options.handler).toBe('function');

    await h.service.onApplicationShutdown();
    expect(h.consumerClose).toHaveBeenCalledTimes(1);
    expect(h.connectionClose).toHaveBeenCalledTimes(1);
  });

  it('falls back to the topology queue name when NOTIFICATION_QUEUE is unset', () => {
    const h = build({});
    expect(h.service.queue).toBe(NOTIFICATION_EVENTS_QUEUE);
  });

  it('survives a broker outage at startup (HTTP side keeps running)', async () => {
    const h = build({ NOTIFICATION_CONSUMER_ENABLED: 'true' });
    h.consume.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(h.service.onApplicationBootstrap()).resolves.toBeUndefined();

    // Not consuming: shutdown must not touch the broker.
    await h.service.onApplicationShutdown();
    expect(h.consumerClose).not.toHaveBeenCalled();
    expect(h.connectionClose).not.toHaveBeenCalled();
  });
});

describe('NotificationConsumerService.dispatch', () => {
  it('acks and runs the handler through the idempotency store', async () => {
    const h = build({}, [orderPaidHandler]);
    const msg = envelope();

    const outcome = await h.service.dispatch(msg);

    expect(outcome).toBe('ack');
    expect(h.runOnce).toHaveBeenCalledTimes(1);
    const [messageId, consumerName, meta, work] = h.runOnce.mock.calls[0];
    expect(messageId).toBe(msg.eventId);
    expect(consumerName).toBe(NOTIFICATION_EVENTS_QUEUE);
    expect(meta).toEqual({ eventType: 'OrderPaid', traceId: 'trace-1' });
    expect(typeof work).toBe('function');

    // The handler receives the envelope and the claim transaction manager.
    const manager = { __tx: true };
    h.runOnce.mockImplementationOnce(async (_a, _b, _c, fn) => {
      await fn(manager);
      return { duplicate: false };
    });
    await h.service.dispatch(msg);
    const call = (
      orderPaidHandler.handle as ReturnType<typeof vi.fn>
    ).mock.calls.at(-1)?.[0];
    expect(call.envelope).toEqual(msg);
    expect(call.manager).toBe(manager);
  });

  it('acks a duplicate delivery without failing', async () => {
    const h = build({}, [orderPaidHandler]);
    h.runOnce.mockResolvedValueOnce({ duplicate: true });

    await expect(h.service.dispatch(envelope())).resolves.toBe('ack');
  });

  it('dead-letters an event that has no registered handler (never ack-and-drop)', async () => {
    const h = build({}, []);
    await expect(h.service.dispatch(envelope())).resolves.toBe('deadletter');
    expect(h.runOnce).not.toHaveBeenCalled();
  });

  it('dead-letters a permanent handler failure', async () => {
    const failing: NotificationEventHandler = {
      eventType: 'OrderPaid',
      handle: vi.fn(async () => {
        throw new NotificationPermanentError('unsupported state');
      }),
    };
    const h = build({}, [failing]);
    await expect(h.service.dispatch(envelope())).resolves.toBe('deadletter');
  });

  it('retries a transient handler failure', async () => {
    const failing: NotificationEventHandler = {
      eventType: 'OrderPaid',
      handle: vi.fn(async () => {
        throw new Error('connection reset');
      }),
    };
    const h = build({}, [failing]);
    await expect(h.service.dispatch(envelope())).resolves.toBe('retry');
  });
});

describe('NotificationConsumerService post-commit hooks (NEB-73)', () => {
  it('runs hooks only after the claim transaction committed, once per message', async () => {
    let committed = false;
    const hookCalls: boolean[] = [];
    const handler: NotificationEventHandler = {
      eventType: 'OrderPaid',
      handle: vi.fn(async (context) => {
        // Fresh, empty hook list per message (no cross-message leakage).
        expect(context.postCommitHooks).toEqual([]);
        context.postCommitHooks.push(async () => {
          hookCalls.push(committed);
        });
      }),
    };
    const h = build({}, [handler]);
    h.runOnce.mockImplementationOnce(async (_a, _b, _c, work) => {
      await work({});
      // The real repository resolves runOnce only AFTER the commit.
      committed = true;
      return { duplicate: false };
    });

    await expect(h.service.dispatch(envelope())).resolves.toBe('ack');
    expect(hookCalls).toEqual([true]);
  });

  it('never runs hooks for a duplicate delivery', async () => {
    const hook = vi.fn(async () => undefined);
    const handler: NotificationEventHandler = {
      eventType: 'OrderPaid',
      handle: vi.fn(async (context) => {
        context.postCommitHooks.push(hook);
      }),
    };
    const h = build({}, [handler]);
    // Contract-impossible on purpose (the real repository skips work for
    // duplicates): proves the explicit duplicate guard, not just the empty
    // hook list.
    h.runOnce.mockImplementationOnce(async (_a, _b, _c, work) => {
      await work({});
      return { duplicate: true };
    });

    await expect(h.service.dispatch(envelope())).resolves.toBe('ack');
    expect(hook).not.toHaveBeenCalled();
  });

  it('does not run hooks when the handler fails inside the transaction', async () => {
    const hook = vi.fn(async () => undefined);
    const handler: NotificationEventHandler = {
      eventType: 'OrderPaid',
      handle: vi.fn(async (context) => {
        context.postCommitHooks.push(hook);
        throw new Error('connection reset');
      }),
    };
    const h = build({}, [handler]);

    // Rolled back -> transient classification -> retry, hooks dropped.
    await expect(h.service.dispatch(envelope())).resolves.toBe('retry');
    expect(hook).not.toHaveBeenCalled();
  });

  it('acks even when a post-commit hook fails (a committed event is never retried)', async () => {
    const handler: NotificationEventHandler = {
      eventType: 'OrderPaid',
      handle: vi.fn(async (context) => {
        context.postCommitHooks.push(async () => {
          throw new Error('dispatch exploded');
        });
      }),
    };
    const h = build({}, [handler]);

    await expect(h.service.dispatch(envelope())).resolves.toBe('ack');
  });
});
