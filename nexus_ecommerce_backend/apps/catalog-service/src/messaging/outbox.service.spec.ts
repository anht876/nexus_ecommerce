import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { SensitiveDataDetectedError } from '@nexus/event-bus';
import { OutboxService } from './outbox.service.js';
import { OutboxEventEntity } from '../database/entities/outbox-event.entity.js';

function makeManager() {
  const repo = {
    create: vi.fn((data: any) => ({ ...data })),
    save: vi.fn(async (entity: any) => entity),
  };
  const manager = {
    getRepository: vi.fn().mockReturnValue(repo),
  } as unknown as EntityManager;
  return { manager, repo };
}

describe('OutboxService (NEX-CAT-07)', () => {
  let service: OutboxService;
  let manager: EntityManager;
  let repo: ReturnType<typeof makeManager>['repo'];

  beforeEach(async () => {
    const built = makeManager();
    manager = built.manager;
    repo = built.repo;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OutboxService,
        { provide: DataSource, useValue: { manager } as unknown as DataSource },
      ],
    }).compile();
    service = module.get(OutboxService);
  });

  it('writes one outbox row with a UUID eventId and validated payload', async () => {
    const eventId = await service.enqueue(manager, {
      eventType: 'ProductCreated',
      eventVersion: 1,
      aggregateType: 'Product',
      aggregateId: '00000000-0000-4000-8000-000000000001',
      payload: {
        productId: '00000000-0000-4000-8000-000000000001',
        sellerId: null,
        categoryId: null,
        brand: 'Nexus',
        name: 'Demo',
        slug: 'demo',
        status: 'DRAFT',
        occurredAt: '2026-10-20T00:00:00.000Z',
      },
    });

    expect(eventId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(repo.save).toHaveBeenCalledOnce();
    const saved = repo.save.mock.calls[0][0];
    expect(saved.eventId).toBe(eventId);
    expect(saved.eventType).toBe('ProductCreated');
    expect(saved.eventVersion).toBe(1);
    expect(saved.traceId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    ); // envelope builder generates a UUID when traceId is omitted
    expect(saved.aggregateType).toBe('Product');
    expect(saved.payload).toMatchObject({
      productId: '00000000-0000-4000-8000-000000000001',
    });
  });

  it('generates a stable UUID for eventId, never trusts caller-supplied values', async () => {
    const eventId = await service.enqueue(manager, {
      eventType: 'ProductDeleted',
      eventVersion: 1,
      aggregateType: 'Product',
      aggregateId: '00000000-0000-4000-8000-000000000001',
      payload: {
        productId: '00000000-0000-4000-8000-000000000001',
        occurredAt: '2026-10-20T00:00:00.000Z',
      },
    });
    expect(eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
  });

  it('uses caller-provided traceId when supplied', async () => {
    await service.enqueue(manager, {
      eventType: 'ProductDeleted',
      eventVersion: 1,
      aggregateType: 'Product',
      aggregateId: '00000000-0000-4000-8000-000000000001',
      traceId: 'trace-upstream-42',
      payload: {
        productId: '00000000-0000-4000-8000-000000000001',
        occurredAt: '2026-10-20T00:00:00.000Z',
      },
    });
    expect(repo.save.mock.calls[0][0].traceId).toBe('trace-upstream-42');
  });

  it('rejects unknown event types before touching the DB', async () => {
    await expect(
      service.enqueue(manager, {
        eventType: 'TotallyMadeUp',
        eventVersion: 1,
        aggregateType: 'Product',
        aggregateId: 'x',
        payload: {},
      }),
    ).rejects.toThrow(/Unknown event type/);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects unsupported versions of known events', async () => {
    await expect(
      service.enqueue(manager, {
        eventType: 'ProductCreated',
        eventVersion: 99,
        aggregateType: 'Product',
        aggregateId: 'x',
        payload: {
          productId: '00000000-0000-4000-8000-000000000001',
        },
      }),
    ).rejects.toThrow(/Unsupported version/);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects payloads that violate the schema', async () => {
    await expect(
      service.enqueue(manager, {
        eventType: 'ProductCreated',
        eventVersion: 1,
        aggregateType: 'Product',
        aggregateId: 'x',
        payload: {
          // productId missing
          sellerId: null,
          categoryId: null,
          brand: null,
          name: 'Demo',
          slug: 'demo',
          status: 'DRAFT',
          occurredAt: '2026-10-20T00:00:00.000Z',
        },
      }),
    ).rejects.toThrow();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('rejects payloads containing sensitive fields', async () => {
    await expect(
      service.enqueue(manager, {
        eventType: 'ProductCreated',
        eventVersion: 1,
        aggregateType: 'Product',
        aggregateId: 'x',
        payload: {
          productId: '00000000-0000-4000-8000-000000000001',
          sellerId: null,
          categoryId: null,
          brand: null,
          name: 'Demo',
          slug: 'demo',
          status: 'DRAFT',
          occurredAt: '2026-10-20T00:00:00.000Z',
          password: 'leaked',
        } as never,
      }),
    ).rejects.toBeInstanceOf(SensitiveDataDetectedError);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('uses the caller-supplied manager (same transaction) — DB errors propagate', async () => {
    repo.save.mockRejectedValueOnce(new Error('simulated db failure'));
    await expect(
      service.enqueue(manager, {
        eventType: 'ProductDeleted',
        eventVersion: 1,
        aggregateType: 'Product',
        aggregateId: '00000000-0000-4000-8000-000000000001',
        payload: {
          productId: '00000000-0000-4000-8000-000000000001',
          occurredAt: '2026-10-20T00:00:00.000Z',
        },
      }),
    ).rejects.toThrow('simulated db failure');
    expect(manager.getRepository).toHaveBeenCalledWith(OutboxEventEntity);
  });
});
