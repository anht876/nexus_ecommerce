import { describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import {
  buildStoredPayload,
  EmailWebhookService,
  type SendgridWebhookEvent,
} from './email-webhook.service.js';

const DELIVERY_ID = 'dddddddd-7777-4777-8777-777777777777';
const NOTIFICATION_ID = 'cccccccc-3333-4333-8333-333333333333';

function event(
  overrides: Partial<SendgridWebhookEvent> = {},
): SendgridWebhookEvent {
  return {
    event: 'delivered',
    sg_event_id: 'sg-evt-1',
    sg_message_id: 'msg-1',
    email: 'nguyen@example.com',
    timestamp: 1730000000,
    ...overrides,
  };
}

interface FakeState {
  delivery: { id: string; notificationId: string; status: string } | null;
  duplicateEvents?: boolean;
}

function build(state: Partial<FakeState> = {}) {
  const full: FakeState = {
    delivery: {
      id: DELIVERY_ID,
      notificationId: NOTIFICATION_ID,
      status: 'SENT',
    },
    duplicateEvents: false,
    ...state,
  };
  const deliveryUpdates: unknown[][] = [];
  const notificationUpdates: unknown[][] = [];
  const eventInserts: unknown[][] = [];

  const route = async (sql: string, params: unknown[]): Promise<unknown[]> => {
    if (/FROM email_deliveries/.test(sql)) {
      return full.delivery ? [full.delivery] : [];
    }
    if (/INSERT INTO email_delivery_events/.test(sql)) {
      if (full.duplicateEvents) return [];
      eventInserts.push(params);
      return [{ id: 'evt-row' }];
    }
    if (/UPDATE email_deliveries/.test(sql)) {
      deliveryUpdates.push(params);
      return [];
    }
    if (/UPDATE notifications/.test(sql)) {
      notificationUpdates.push(params);
      return [];
    }
    return [];
  };

  const manager = { query: route };
  const db = {
    query: route,
    transaction: async (work: (m: typeof manager) => Promise<unknown>) =>
      work(manager),
  } as unknown as DataSource;

  return {
    service: new EmailWebhookService(db),
    deliveryUpdates,
    notificationUpdates,
    eventInserts,
  };
}

describe('EmailWebhookService.processEvents', () => {
  it('advances SENT -> DELIVERED on a delivered event and mirrors it on the notification', async () => {
    const { service, deliveryUpdates, notificationUpdates } = build();
    const result = await service.processEvents([event()]);

    expect(result).toEqual({
      received: 1,
      stored: 1,
      duplicated: 0,
      unmatched: 0,
      transitioned: 1,
    });
    expect(deliveryUpdates[0][0]).toBe('DELIVERED');
    expect(deliveryUpdates[0][1]).toBe(DELIVERY_ID);
    expect(notificationUpdates[0][0]).toBe('DELIVERED');
    expect(notificationUpdates[0][1]).toBe(NOTIFICATION_ID);
  });

  it.each([
    ['bounce', 'BOUNCED'],
    ['dropped', 'BOUNCED'],
  ])('maps %s to %s', async (sgEvent, expected) => {
    const { service, deliveryUpdates } = build();
    await service.processEvents([event({ event: sgEvent })]);
    expect(deliveryUpdates[0][0]).toBe(expected);
  });

  it('counts duplicates and does NOT re-apply state on replay', async () => {
    const { service, deliveryUpdates, notificationUpdates } = build({
      duplicateEvents: true,
    });
    const result = await service.processEvents([event(), event()]);

    expect(result.duplicated).toBe(2);
    expect(result.transitioned).toBe(0);
    expect(deliveryUpdates).toHaveLength(0);
    expect(notificationUpdates).toHaveLength(0);
  });

  it('never regresses a terminal delivery (already DELIVERED)', async () => {
    const { service, deliveryUpdates, notificationUpdates } = build({
      delivery: {
        id: DELIVERY_ID,
        notificationId: NOTIFICATION_ID,
        status: 'DELIVERED',
      },
    });
    const result = await service.processEvents([
      event({ event: 'bounce', sg_event_id: 'late-bounce' }),
    ]);

    expect(result.transitioned).toBe(0);
    expect(result.stored).toBe(1);
    expect(deliveryUpdates).toHaveLength(0);
    expect(notificationUpdates).toHaveLength(0);
  });

  it('stores unmatched events (unknown sg_message_id) without a transition', async () => {
    const { service, deliveryUpdates } = build({ delivery: null });
    const result = await service.processEvents([event()]);

    expect(result.unmatched).toBe(1);
    expect(result.transitioned).toBe(0);
    expect(deliveryUpdates).toHaveLength(0);
  });

  it('records non-status events (processed/open/click) without moving the state', async () => {
    const { service, deliveryUpdates } = build();
    const result = await service.processEvents([
      event({ event: 'open', sg_event_id: 'open-1' }),
    ]);

    expect(result.stored).toBe(1);
    expect(result.transitioned).toBe(0);
    expect(deliveryUpdates).toHaveLength(0);
  });

  it('ignores malformed events and processes the rest of the batch', async () => {
    const { service } = build();
    const result = await service.processEvents([
      { event: 'delivered' }, // missing sg_event_id
      'nope',
      null,
      event({ sg_event_id: 'good-1' }),
    ]);

    expect(result.received).toBe(4);
    expect(result.stored).toBe(1);
  });

  it('stores events without sg_message_id as unmatched', async () => {
    const { service } = build();
    const payload = event({ sg_event_id: 'no-msg' });
    delete (payload as Partial<SendgridWebhookEvent>).sg_message_id;
    const result = await service.processEvents([payload]);
    expect(result.unmatched).toBe(1);
  });
});

describe('buildStoredPayload', () => {
  it('whitelists fields, masks the email and truncates the reason', () => {
    const payload = buildStoredPayload(
      event({
        event: 'bounce',
        reason: 'x'.repeat(500),
        status: '5.1.1',
      }),
    );
    expect(payload.email_masked).toBe('n*****@example.com');
    expect(payload).not.toHaveProperty('email');
    expect((payload.reason as string).length).toBe(300);
    expect(payload.provider_status).toBe('5.1.1');
    expect(payload.event).toBe('bounce');
    expect(payload.sg_message_id).toBe('msg-1');
  });

  it('omits absent optional fields', () => {
    const minimal = buildStoredPayload({
      event: 'processed',
      sg_event_id: 'e',
    });
    expect(Object.keys(minimal).sort()).toEqual(['event']);
  });
});

describe('EmailWebhookService infrastructure errors', () => {
  it('propagates DB failures so the provider retries (5xx), never a silent 200', async () => {
    const manager = {
      query: vi.fn(async (sql: string) => {
        if (/FROM email_deliveries/.test(sql)) throw new Error('deadlock');
        return [];
      }),
    };
    const db = {
      query: manager.query,
      transaction: async (work: (m: typeof manager) => Promise<unknown>) =>
        work(manager),
    } as unknown as DataSource;
    const service = new EmailWebhookService(db);

    await expect(
      service.processEvents([event({ sg_event_id: 'boom' })]),
    ).rejects.toThrow('deadlock');
  });
});
