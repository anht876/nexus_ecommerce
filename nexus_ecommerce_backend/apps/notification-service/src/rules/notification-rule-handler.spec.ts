import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@nexus/event-bus';
import type { NotificationDispatchService } from '../channels/dispatch.service.js';
import type { NotificationEventContext } from '../consumer/event-handler.interface.js';
import { NotificationRuleHandler } from './notification-rule-handler.js';
import { NOTIFICATION_RULES_BY_EVENT } from './notification-rules.js';
import type { NotificationRulesService } from './notification-rules.service.js';

function buildContext(): NotificationEventContext {
  return {
    envelope: {
      eventId: randomUUID(),
      eventType: 'Outbid',
      eventVersion: 1,
      producer: 'auction-service',
      timestamp: new Date().toISOString(),
      traceId: 'trace-1',
      payload: {},
    } as EventEnvelope,
    manager: {} as EntityManager,
    postCommitHooks: [],
  };
}

function build(options: {
  created?: string[];
  applyError?: Error;
  dispatchFailsFor?: string[];
}) {
  const rule = NOTIFICATION_RULES_BY_EVENT.get('Outbid')!;
  const apply = vi.fn(async () => {
    if (options.applyError) throw options.applyError;
    return {
      created: (options.created ?? []).map((id) => ({
        id,
        userId: randomUUID(),
        channel: 'EMAIL' as const,
      })),
      duplicates: 0,
    };
  });
  const rules = { apply } as unknown as NotificationRulesService;
  const dispatched: string[] = [];
  const dispatchFn = vi.fn(async (id: string) => {
    if (options.dispatchFailsFor?.includes(id)) {
      throw new Error(`dispatch failed for ${id}`);
    }
    dispatched.push(id);
    return { status: 'SENT' as const };
  });
  const dispatch = {
    dispatch: dispatchFn,
  } as unknown as NotificationDispatchService;
  const handler = new NotificationRuleHandler(rule, rules, dispatch);
  return { handler, apply, dispatchFn, dispatched, rule };
}

describe('NotificationRuleHandler', () => {
  it('is registered for the rule event type', () => {
    const { handler } = build({});
    expect(handler.eventType).toBe('Outbid');
  });

  it('applies the rule inside the claim transaction', async () => {
    const { handler, apply, rule } = build({ created: ['n-1'] });
    const context = buildContext();

    await handler.handle(context);

    expect(apply).toHaveBeenCalledWith(rule, context.envelope, context.manager);
  });

  it('registers a post-commit hook that dispatches every created notification in order', async () => {
    const { handler, dispatchFn, dispatched } = build({
      created: ['n-1', 'n-2'],
    });
    const context = buildContext();

    await handler.handle(context);
    expect(context.postCommitHooks).toHaveLength(1);
    // Nothing is dispatched inside the transaction.
    expect(dispatchFn).not.toHaveBeenCalled();

    await context.postCommitHooks[0]!();
    expect(dispatched).toEqual(['n-1', 'n-2']);
  });

  it('registers no hook when the rule created nothing (deduped or no channels)', async () => {
    const { handler } = build({ created: [] });
    const context = buildContext();

    await handler.handle(context);

    expect(context.postCommitHooks).toHaveLength(0);
  });

  it('swallows dispatch failures: the hook resolves and the remaining ids are still dispatched', async () => {
    const { handler, dispatched } = build({
      created: ['n-1', 'n-2', 'n-3'],
      dispatchFailsFor: ['n-1', 'n-3'],
    });
    const context = buildContext();
    await handler.handle(context);

    await expect(context.postCommitHooks[0]!()).resolves.toBeUndefined();
    expect(dispatched).toEqual(['n-2']);
  });

  it('propagates rule failures (the consumer classifies them, the transaction rolls back)', async () => {
    const { handler } = build({
      applyError: new Error('constraint violation'),
    });

    await expect(handler.handle(buildContext())).rejects.toThrow(
      'constraint violation',
    );
  });
});
