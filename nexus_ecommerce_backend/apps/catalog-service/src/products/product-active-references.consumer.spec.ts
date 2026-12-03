import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { ProductActiveReferencesConsumer } from './product-active-references.consumer.js';
import { ProductActiveReferenceEntity } from '../database/entities/product-active-reference.entity.js';

function makeDb() {
  const qb = {
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    orUpdate: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({}),
  };
  const repo = {
    createQueryBuilder: vi.fn().mockReturnValue(qb),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    count: vi.fn().mockResolvedValue(0),
  };
  const getRepository = vi.fn().mockReturnValue(repo);
  return { getRepository, repo, qb } as unknown as DataSource & {
    repo: typeof repo;
    qb: typeof qb;
  };
}

describe('ProductActiveReferencesConsumer', () => {
  let consumer: ProductActiveReferencesConsumer;
  let db: ReturnType<typeof makeDb>;

  beforeEach(async () => {
    db = makeDb();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductActiveReferencesConsumer,
        { provide: DataSource, useValue: db },
      ],
    }).compile();
    consumer = module.get(ProductActiveReferencesConsumer);
  });

  describe('apply() — reference-opened', () => {
    it('inserts an active reference with ON CONFLICT DO UPDATE (idempotent)', async () => {
      await consumer.apply({
        type: 'reference-opened',
        productId: 'prod-1',
        referenceType: 'ORDER',
        referenceId: 'order-123',
        reason: 'OrderCreated',
        sourceEventId: 'evt-1',
      });

      expect(db.repo.createQueryBuilder).toHaveBeenCalled();
      expect(db.qb.insert).toHaveBeenCalled();
      expect(db.qb.into).toHaveBeenCalledWith(ProductActiveReferenceEntity);
      expect(db.qb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 'prod-1',
          referenceType: 'ORDER',
          referenceId: 'order-123',
          isActive: true,
          reason: 'OrderCreated',
          sourceEventId: 'evt-1',
        }),
      );
      expect(db.qb.orUpdate).toHaveBeenCalledWith(
        ['is_active', 'released_at', 'reason', 'source_event_id', 'updated_at'],
        ['product_id', 'reference_type', 'reference_id'],
      );
    });

    it('uses NULL for optional reason/sourceEventId when omitted', async () => {
      await consumer.apply({
        type: 'reference-opened',
        productId: 'prod-1',
        referenceType: 'AUCTION',
        referenceId: 'auc-42',
      });

      expect(db.qb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 'prod-1',
          referenceType: 'AUCTION',
          referenceId: 'auc-42',
          reason: null,
          sourceEventId: null,
        }),
      );
    });

    it('re-opens a previously closed reference (released_at = NULL)', async () => {
      await consumer.apply({
        type: 'reference-opened',
        productId: 'prod-1',
        referenceType: 'ORDER',
        referenceId: 'order-123',
      });

      expect(db.qb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          releasedAt: null,
          isActive: true,
        }),
      );
      expect(db.qb.orUpdate).toHaveBeenCalledWith(
        expect.arrayContaining(['released_at']),
        expect.any(Array),
      );
    });

    it('propagates DB errors instead of swallowing them', async () => {
      db.qb.execute.mockRejectedValueOnce(new Error('connection lost'));

      await expect(
        consumer.apply({
          type: 'reference-opened',
          productId: 'prod-1',
          referenceType: 'ORDER',
          referenceId: 'o1',
        }),
      ).rejects.toThrow('connection lost');
    });
  });

  describe('apply() — reference-closed', () => {
    it('marks an existing active reference as closed', async () => {
      await consumer.apply({
        type: 'reference-closed',
        productId: 'prod-1',
        referenceType: 'ORDER',
        referenceId: 'order-123',
        reason: 'OrderCompleted',
      });

      expect(db.repo.update).toHaveBeenCalledWith(
        {
          productId: 'prod-1',
          referenceType: 'ORDER',
          referenceId: 'order-123',
          isActive: true,
        },
        expect.objectContaining({
          isActive: false,
          releasedAt: expect.any(Date),
          updatedAt: expect.any(Date),
        }),
      );
    });

    it('is a no-op when the reference is already closed', async () => {
      db.repo.update.mockResolvedValueOnce({ affected: 0 });

      await consumer.apply({
        type: 'reference-closed',
        productId: 'prod-1',
        referenceType: 'ORDER',
        referenceId: 'order-123',
      });

      expect(db.repo.update).toHaveBeenCalled();
    });
  });

  describe('apply() — unknown event type', () => {
    it('logs a warning and does not touch the database', async () => {
      await consumer.apply({
        type: 'something-else' as unknown as 'reference-opened',
        productId: 'prod-1',
        referenceType: 'ORDER',
        referenceId: 'order-123',
      });

      expect(db.repo.createQueryBuilder).not.toHaveBeenCalled();
      expect(db.repo.update).not.toHaveBeenCalled();
    });
  });

  describe('countActive()', () => {
    it('returns the numeric count of active references', async () => {
      db.repo.count.mockResolvedValueOnce(3);
      await expect(consumer.countActive('prod-1')).resolves.toBe(3);
      expect(db.repo.count).toHaveBeenCalledWith({
        where: { productId: 'prod-1', isActive: true },
      });
    });

    it('returns 0 when no active references exist', async () => {
      db.repo.count.mockResolvedValueOnce(0);
      await expect(consumer.countActive('prod-1')).resolves.toBe(0);
    });

    it('returns 0 when no rows are returned at all', async () => {
      db.repo.count.mockResolvedValueOnce(0);
      await expect(consumer.countActive('prod-1')).resolves.toBe(0);
    });
  });
});
