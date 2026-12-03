import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { OutboxPublisherService } from './outbox-publisher.service.js';
import { RabbitmqClient } from './rabbitmq.client.js';

function makeDb() {
  const query = vi.fn();
  const db = {
    query,
    transaction: vi.fn(async (work: (manager: any) => Promise<unknown>) =>
      work({ query }),
    ),
  } as unknown as DataSource;
  return { db, query };
}

function makeRabbit(ready = true) {
  const rabbit = {
    isReady: vi.fn().mockReturnValue(ready),
    connect: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockResolvedValue(undefined),
  } as unknown as RabbitmqClient;
  return rabbit;
}

function claimRow(overrides: Record<string, any> = {}) {
  return {
    id: '00000000-0000-4000-8000-0000000000aa',
    event_id: '11111111-1111-4111-8111-111111111111',
    event_type: 'ProductCreated',
    event_version: 1,
    trace_id: null,
    aggregate_type: 'Product',
    aggregate_id: '22222222-2222-4222-8222-222222222222',
    payload: {
      productId: '22222222-2222-4222-8222-222222222222',
      sellerId: null,
      categoryId: null,
      brand: null,
      name: 'Demo',
      slug: 'demo',
      status: 'DRAFT',
      occurredAt: '2026-10-20T00:00:00.000Z',
    },
    occurred_at: new Date('2026-10-20T00:00:00.000Z'),
    attempts: 1,
    ...overrides,
  };
}

describe('OutboxPublisherService (NEX-CAT-07)', () => {
  it('returns zeros when the broker is unavailable and connect fails', async () => {
    const { db, query } = makeDb();
    const rabbit = makeRabbit(false);
    (rabbit.connect as any).mockRejectedValueOnce(new Error('down'));
    const svc = new OutboxPublisherService(db, rabbit);

    await expect(svc.runOnce()).resolves.toEqual({
      claimed: 0,
      published: 0,
      failed: 0,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('claims a batch, publishes each row, and marks them published', async () => {
    const { db, query } = makeDb();
    const rabbit = makeRabbit(true);
    const rows = [
      claimRow(),
      claimRow({
        id: '00000000-0000-4000-8000-0000000000bb',
        event_id: '11111111-1111-4111-8111-111111111112',
      }),
    ];
    query
      .mockResolvedValueOnce(rows) // claim
      .mockResolvedValueOnce(undefined) // mark attempts
      .mockResolvedValueOnce(undefined) // mark published
      .mockResolvedValueOnce(undefined); // (no failures → fourth call is not executed unless failures exist)

    const svc = new OutboxPublisherService(db, rabbit);
    const result = await svc.runOnce();

    expect(result).toEqual({ claimed: 2, published: 2, failed: 0 });
    expect(rabbit.publish).toHaveBeenCalledTimes(2);
    // Envelope shape must match the EventEnvelope contract.
    const first = (rabbit.publish as any).mock.calls[0][0];
    expect(first.routingKey).toBe('catalog.ProductCreated');
    const envelope = JSON.parse(first.body.toString('utf8'));
    expect(envelope).toMatchObject({
      eventId: '11111111-1111-4111-8111-111111111111',
      eventType: 'ProductCreated',
      eventVersion: 1,
      producer: 'catalog-service',
      traceId: '11111111-1111-4111-8111-111111111111', // fallback
    });
    expect(envelope.timestamp).toBe('2026-10-20T00:00:00.000Z');
    expect(envelope.payload.productId).toBe(
      '22222222-2222-4222-8222-222222222222',
    );
    // Third query marks the batch published in a single UPDATE.
    expect(query.mock.calls[2][0]).toContain('SET published_at = NOW()');
  });

  it('records last_error without marking rows published when a publish fails', async () => {
    const { db, query } = makeDb();
    const rabbit = makeRabbit(true);
    const row = claimRow();
    query
      .mockResolvedValueOnce([row]) // claim
      .mockResolvedValueOnce(undefined) // mark attempts
      .mockResolvedValueOnce(undefined); // last_error update
    (rabbit.publish as any).mockRejectedValueOnce(
      new Error('connection reset'),
    );

    const svc = new OutboxPublisherService(db, rabbit);
    const result = await svc.runOnce();

    expect(result).toEqual({ claimed: 1, published: 0, failed: 1 });
    expect(query.mock.calls[2][0]).toContain('SET last_error = $2');
    expect(query.mock.calls[2][1][1]).toContain('connection reset');
  });

  it('leaves the row unpublishable when its event type is not registered', async () => {
    const { db, query } = makeDb();
    const rabbit = makeRabbit(true);
    query
      .mockResolvedValueOnce([claimRow({ event_type: 'GhostEvent' })])
      .mockResolvedValueOnce(undefined) // mark attempts
      .mockResolvedValueOnce(undefined); // last_error update

    const svc = new OutboxPublisherService(db, rabbit);
    const result = await svc.runOnce();

    expect(result).toEqual({ claimed: 1, published: 0, failed: 1 });
    expect(rabbit.publish).not.toHaveBeenCalled();
    expect(query.mock.calls[2][1][1]).toContain('unregistered event');
  });

  it('skips concurrently when a previous tick is still running', async () => {
    const { db, query } = makeDb();
    const rabbit = makeRabbit(true);
    // Simulate a slow claim so the second tick collides with the first.
    let resolveClaim: (v: unknown[]) => void = () => undefined;
    const slowClaim = new Promise<unknown[]>((resolve) => {
      resolveClaim = resolve;
    });
    query.mockReturnValueOnce(slowClaim).mockResolvedValue(undefined);

    const svc = new OutboxPublisherService(db, rabbit);
    const first = svc.tick();
    const second = await svc.tick();
    expect(second).toEqual({ claimed: 0, published: 0, failed: 0 });
    resolveClaim([]);
    await first;
  });

  it('uses exponential backoff — claim query mentions LEAST/POWER and last_attempt_at', async () => {
    const { db, query } = makeDb();
    const rabbit = makeRabbit(true);
    query.mockResolvedValueOnce([]);

    const svc = new OutboxPublisherService(db, rabbit);
    await svc.runOnce();

    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('FOR UPDATE OF e SKIP LOCKED');
    expect(sql).toContain('last_attempt_at');
    expect(sql).toContain('POWER(2, GREATEST(e.attempts - 1, 0))');
  });
});
