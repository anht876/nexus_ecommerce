import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@nexus/event-bus';
import type { ChannelRoutingService } from '../channels/routing.service.js';
import { NotificationPermanentError } from '../consumer/error-classifier.js';
import type { NotificationChannel } from '../preferences/preference.constants.js';
import {
  NOTIFICATION_RULES_BY_EVENT,
  type NotificationRule,
} from './notification-rules.js';
import { NotificationRulesService } from './notification-rules.service.js';

function envelope(
  eventType: string,
  payload: Record<string, unknown>,
  overrides: Partial<EventEnvelope> = {},
): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType,
    eventVersion: 1,
    producer: 'auction-service',
    timestamp: new Date().toISOString(),
    traceId: `trace-${randomUUID()}`,
    payload,
    ...overrides,
  } as EventEnvelope;
}

function outbidPayload(overrides: Record<string, unknown> = {}) {
  return {
    auctionId: randomUUID(),
    previousBidderId: randomUUID(),
    previousBidAmount: '500000',
    newBidAmount: '510000',
    outbidAt: new Date().toISOString(),
    currency: 'VND',
    ...overrides,
  };
}

interface InsertCall {
  sql: string;
  params: unknown[];
}

function buildManager(insertReturns?: Array<Array<{ id: string }>>): {
  manager: EntityManager;
  inserts: InsertCall[];
} {
  const inserts: InsertCall[] = [];
  let call = 0;
  const manager = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      if (/INSERT INTO notifications/.test(sql)) {
        inserts.push({ sql, params });
        if (insertReturns) return insertReturns[call++] ?? [];
        return [{ id: randomUUID() }];
      }
      return [];
    }),
  } as unknown as EntityManager;
  return { manager, inserts };
}

function buildRouting(channelsPerRecipient: NotificationChannel[][]) {
  const queue = [...channelsPerRecipient];
  const routeForType = vi.fn(async () => queue.shift() ?? []);
  const routing = { routeForType } as unknown as ChannelRoutingService;
  return { routing, routeForType };
}

function build(channelsPerRecipient: NotificationChannel[][] = []) {
  const { routing, routeForType } = buildRouting(channelsPerRecipient);
  const service = new NotificationRulesService(routing);
  return { service, routeForType };
}

describe('NotificationRulesService', () => {
  it('creates one PENDING row per routed channel with rendered title/content and the dedup conflict target', async () => {
    const { service } = build([['EMAIL', 'PUSH']]);
    const { manager, inserts } = buildManager();
    const payload = outbidPayload();
    const event = envelope('Outbid', payload);

    const result = await service.apply(
      NOTIFICATION_RULES_BY_EVENT.get('Outbid')!,
      event,
      manager,
    );

    expect(result.created).toHaveLength(2);
    expect(result.duplicates).toBe(0);
    expect(inserts).toHaveLength(2);
    for (const insert of inserts) {
      expect(insert.sql).toContain(
        'ON CONFLICT (source_event_id, user_id, channel) DO NOTHING',
      );
      const [userId, type, channel, title, content, sourceEventId, traceId] =
        insert.params;
      expect(userId).toBe(payload.previousBidderId);
      expect(type).toBe('AUCTION_ACTIVITY');
      expect(['EMAIL', 'PUSH']).toContain(channel);
      expect(title).toBe('Bạn đã bị vượt giá');
      expect(content).toContain(payload.auctionId as string);
      expect(content).toContain(`${payload.newBidAmount} ${payload.currency}`);
      expect(sourceEventId).toBe(event.eventId);
      expect(traceId).toBe(event.traceId);
    }
    expect(result.created.map((row) => row.channel)).toEqual(['EMAIL', 'PUSH']);
  });

  it('creates notifications for every recipient of one event (AuctionWon: winner and seller)', async () => {
    const { service, routeForType } = build([['EMAIL', 'PUSH'], ['EMAIL']]);
    const { manager, inserts } = buildManager();
    const now = new Date().toISOString();
    const winnerId = randomUUID();
    const sellerId = randomUUID();
    const auctionId = randomUUID();
    const event = envelope(
      'AuctionWon',
      {
        auctionId,
        winnerId,
        sellerId,
        finalPrice: '1500000',
        endedAt: now,
        paymentDeadline: now,
        currency: 'VND',
      },
      { producer: 'auction-service' },
    );

    const result = await service.apply(
      NOTIFICATION_RULES_BY_EVENT.get('AuctionWon')!,
      event,
      manager,
    );

    expect(routeForType).toHaveBeenCalledTimes(2);
    expect(routeForType.mock.calls[0][0]).toEqual({
      userId: winnerId,
      type: 'AUCTION_WON',
    });
    expect(routeForType.mock.calls[1][0]).toEqual({
      userId: sellerId,
      type: 'AUCTION_WON',
    });
    expect(result.created).toHaveLength(3);
    expect(inserts.map((insert) => insert.params[0])).toEqual([
      winnerId,
      winnerId,
      sellerId,
    ]);
    // Winner content carries the payment deadline; seller content does not.
    expect(String(inserts[0].params[4])).toContain(now);
    expect(String(inserts[2].params[4])).not.toContain(now);
  });

  it('routes inside the claim transaction (manager passed through to routing)', async () => {
    const { service, routeForType } = build([['PUSH']]);
    const { manager } = buildManager();
    await service.apply(
      NOTIFICATION_RULES_BY_EVENT.get('OrderPaid')!,
      envelope(
        'OrderPaid',
        {
          orderId: 'ORD-1',
          buyerId: randomUUID(),
          amount: '99.90',
          currency: 'VND',
          paymentMethod: 'STRIPE',
          transactionRef: 'tx-1',
          paidAt: new Date().toISOString(),
        },
        { producer: 'commerce-service' },
      ),
      manager,
    );
    expect(routeForType.mock.calls[0][1]).toBe(manager);
  });

  it('creates nothing when routing returns zero channels (opted out on every channel)', async () => {
    const { service } = build([[]]);
    const { manager, inserts } = buildManager();

    const result = await service.apply(
      NOTIFICATION_RULES_BY_EVENT.get('Outbid')!,
      envelope('Outbid', outbidPayload()),
      manager,
    );

    expect(result.created).toEqual([]);
    expect(inserts).toHaveLength(0);
  });

  it('counts rows skipped by the dedup constraint instead of failing', async () => {
    const { service } = build([['EMAIL', 'PUSH']]);
    // Simulates ON CONFLICT DO NOTHING: the constraint already holds both rows.
    const { manager } = buildManager([[], []]);

    const result = await service.apply(
      NOTIFICATION_RULES_BY_EVENT.get('Outbid')!,
      envelope('Outbid', outbidPayload()),
      manager,
    );

    expect(result.created).toEqual([]);
    expect(result.duplicates).toBe(2);
  });

  it('dead-letters a payload that fails the real schema (permanent error, no inserts)', async () => {
    const { service } = build([['EMAIL']]);
    const { manager, inserts } = buildManager();

    await expect(
      service.apply(
        NOTIFICATION_RULES_BY_EVENT.get('Outbid')!,
        envelope(
          'Outbid',
          outbidPayload({ previousBidAmount: 'not-a-decimal' }),
        ),
        manager,
      ),
    ).rejects.toThrow(NotificationPermanentError);
    expect(inserts).toHaveLength(0);
  });

  it('dead-letters when a recipient field is not a UUID (defensive: schema drift)', async () => {
    const { service } = build([['EMAIL']]);
    const { manager, inserts } = buildManager();
    // A lax schema that passes but guarantees no recipient field.
    const driftRule: NotificationRule = {
      eventType: 'Outbid',
      notificationType: 'AUCTION_ACTIVITY',
      status: 'ACTIVE',
      payloadSchema: z.object({}).passthrough(),
      recipients: [
        {
          role: 'PREVIOUS_BIDDER',
          field: 'previousBidderId',
          titleTemplate: 't',
          contentTemplate: 'c',
        },
      ],
    };

    await expect(
      service.apply(driftRule, envelope('Outbid', {}), manager),
    ).rejects.toThrow(/previousBidderId/);
    expect(inserts).toHaveLength(0);
  });

  it('refuses to run a NEEDS CONFIRMATION rule (no stub-contract notifications)', async () => {
    const { service } = build([['EMAIL']]);
    const { manager, inserts } = buildManager();

    await expect(
      service.apply(
        NOTIFICATION_RULES_BY_EVENT.get('OrderCreated')!,
        envelope(
          'OrderCreated',
          { orderId: 'ORD-1', buyerId: randomUUID() },
          { producer: 'commerce-service' },
        ),
        manager,
      ),
    ).rejects.toThrow(NotificationPermanentError);
    expect(inserts).toHaveLength(0);
  });

  it('stores trace_id as NULL when the envelope carries none', async () => {
    const { service } = build([['EMAIL']]);
    const { manager, inserts } = buildManager();

    await service.apply(
      NOTIFICATION_RULES_BY_EVENT.get('Outbid')!,
      envelope('Outbid', outbidPayload(), { traceId: undefined }),
      manager,
    );

    expect(inserts[0].params[6]).toBeNull();
  });
});
