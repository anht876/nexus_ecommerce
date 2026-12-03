import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CategoriesService, MAX_CATEGORY_DEPTH } from './categories.service.js';
import { CategoryEntity } from '../database/entities/category.entity.js';
import { ProductEntity } from '../database/entities/product.entity.js';
import { OutboxService } from '../messaging/outbox.service.js';

function makeCategoryEntity(
  overrides: Partial<{
    id: string;
    name: string;
    slug: string;
    parentId: string | null;
    depth: number;
    sortOrder: number;
  }> = {},
) {
  return {
    id: overrides.id ?? 'cat-1',
    name: overrides.name ?? 'Electronics',
    slug: overrides.slug ?? 'electronics',
    description: null,
    parentId: overrides.parentId ?? null,
    depth: overrides.depth ?? 0,
    sortOrder: overrides.sortOrder ?? 0,
    isDeleted: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function makeDb() {
  const catQb = {
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({}),
    getOne: vi.fn().mockResolvedValue(makeCategoryEntity()),
    getRawOne: vi.fn(),
    getRawMany: vi.fn().mockResolvedValue([]),
    getCount: vi.fn().mockResolvedValue(0),
    getManyAndCount: vi.fn().mockResolvedValue([[makeCategoryEntity()], 1]),
  };

  const catRepo = {
    findOne: vi.fn().mockResolvedValue(makeCategoryEntity()),
    find: vi.fn().mockResolvedValue([]),
    create: vi.fn((data: any) => ({
      ...data,
      id: data.id ?? 'cat-1',
      isDeleted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
    save: vi.fn(async (entity: any) => ({ ...entity })),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    count: vi.fn().mockResolvedValue(0),
    createQueryBuilder: vi.fn().mockReturnValue(catQb),
    _qb: catQb,
  };

  const prodRepo = {
    count: vi.fn().mockResolvedValue(0),
  };

  const getRepository = vi.fn((entity: any) => {
    if (entity === CategoryEntity) return catRepo;
    if (entity === ProductEntity) return prodRepo;
    return {};
  });

  const manager = {
    getRepository,
  } as unknown as EntityManager;

  const db = {
    manager,
    getRepository,
    transaction: vi.fn(async (cb: (m: EntityManager) => Promise<any>) =>
      cb(manager),
    ),
    catRepo,
    prodRepo,
  } as unknown as DataSource & {
    catRepo: typeof catRepo;
    prodRepo: typeof prodRepo;
  };

  return db;
}

describe('CategoriesService', () => {
  let service: CategoriesService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(async () => {
    db = makeDb();
    const mockOutbox = { enqueue: vi.fn().mockResolvedValue('event-id-mock') };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: DataSource, useValue: db },
        { provide: OutboxService, useValue: mockOutbox },
      ],
    }).compile();
    service = module.get(CategoriesService);
  });

  describe('slugify (private, tested via create)', () => {
    it('generates slug from name when slug not provided', async () => {
      await service.create({ name: 'Hello World' });
      expect(db.catRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'hello-world' }),
      );
    });

    it('strips special characters from slug', async () => {
      await service.create({ name: 'Điện thoại & Máy tính' });
      expect(db.catRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: expect.stringMatching(/^[a-z0-9-]+$/),
        }),
      );
    });
  });

  describe('isSlugTaken()', () => {
    it('returns true when another category has the same slug', async () => {
      db.catRepo._qb.getCount.mockResolvedValueOnce(1);
      expect(await service.isSlugTaken('electronics')).toBe(true);
    });

    it('returns false when no other category has the slug', async () => {
      db.catRepo._qb.getCount.mockResolvedValueOnce(0);
      expect(await service.isSlugTaken('unique-slug')).toBe(false);
    });

    it('excludes self when excludeId is provided (for updates)', async () => {
      db.catRepo._qb.getCount.mockResolvedValueOnce(0);
      const result = await service.isSlugTaken('electronics', 'cat-1');
      expect(result).toBe(false);
      expect(db.catRepo._qb.andWhere).toHaveBeenCalledWith(
        'c.id <> :excludeId',
        { excludeId: 'cat-1' },
      );
    });
  });

  describe('create() — duplicate slug', () => {
    it('throws ConflictException when slug is already taken', async () => {
      db.catRepo._qb.getCount.mockResolvedValueOnce(1);
      await expect(
        service.create({ name: 'Electronics', slug: 'electronics' }),
      ).rejects.toThrow(ConflictException);
    });

    it('sets error code CATEGORY_SLUG_CONFLICT', async () => {
      db.catRepo._qb.getCount.mockResolvedValueOnce(1);
      await expect(
        service.create({ name: 'Electronics' }),
      ).rejects.toMatchObject({
        response: { code: 'CATEGORY_SLUG_CONFLICT' },
      });
    });
  });

  describe('create() — depth limit (MAX_CATEGORY_DEPTH = 3)', () => {
    it('allows depth 0 (root category, no parent)', async () => {
      await expect(service.create({ name: 'Root' })).resolves.toBeDefined();
    });

    it('allows depth 1 (child of root)', async () => {
      db.catRepo.findOne.mockResolvedValueOnce({ depth: 0 });
      await expect(
        service.create({ name: 'Child', parentId: 'root-id' }),
      ).resolves.toBeDefined();
    });

    it('allows depth 3 (MAX_CATEGORY_DEPTH exactly)', async () => {
      db.catRepo.findOne.mockResolvedValueOnce({ depth: 2 });
      await expect(
        service.create({ name: 'Deep Leaf', parentId: 'grandparent-id' }),
      ).resolves.toBeDefined();
    });

    it(`throws BadRequestException when depth would exceed ${MAX_CATEGORY_DEPTH}`, async () => {
      db.catRepo.findOne.mockResolvedValueOnce({ depth: 3 });
      await expect(
        service.create({ name: 'Too Deep', parentId: 'depth-3-parent' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('sets error code CATEGORY_DEPTH_EXCEEDED', async () => {
      db.catRepo.findOne.mockResolvedValueOnce({ depth: MAX_CATEGORY_DEPTH });
      await expect(
        service.create({ name: 'Too Deep', parentId: 'p' }),
      ).rejects.toMatchObject({
        response: { code: 'CATEGORY_DEPTH_EXCEEDED' },
      });
    });
  });

  describe('wouldCreateCycle()', () => {
    it('returns true when childId equals ancestorId (self-loop)', async () => {
      expect(await service.wouldCreateCycle('cat-1', 'cat-1')).toBe(true);
    });

    it('returns true when setting parent to a descendant would create a cycle', async () => {
      db.catRepo._qb.getOne.mockResolvedValueOnce(
        makeCategoryEntity({ id: 'ancestor-id', parentId: 'child-1' }),
      );
      expect(await service.wouldCreateCycle('child-1', 'ancestor-id')).toBe(
        true,
      );
    });

    it('returns false when no cycle would be introduced', async () => {
      db.catRepo._qb.getOne.mockResolvedValueOnce(
        makeCategoryEntity({ id: 'unrelated', parentId: null }),
      );
      expect(await service.wouldCreateCycle('cat-1', 'unrelated')).toBe(false);
    });
  });

  describe('update() — cycle detection', () => {
    it('throws BadRequestException when reparenting would create a cycle', async () => {
      db.catRepo._qb.getOne
        .mockResolvedValueOnce(
          makeCategoryEntity({ id: 'cat-A', parentId: null }),
        )
        .mockResolvedValueOnce(
          makeCategoryEntity({ id: 'cat-B', parentId: 'cat-A' }),
        );

      await expect(
        service.update('cat-A', { parentId: 'cat-B' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('sets error code CATEGORY_CYCLE_DETECTED', async () => {
      db.catRepo._qb.getOne
        .mockResolvedValueOnce(makeCategoryEntity({ id: 'A' }))
        .mockResolvedValueOnce(makeCategoryEntity({ id: 'B', parentId: 'A' }));

      await expect(
        service.update('A', { parentId: 'B' }),
      ).rejects.toMatchObject({
        response: { code: 'CATEGORY_CYCLE_DETECTED' },
      });
    });

    it('throws BadRequestException for self-parent', async () => {
      db.catRepo._qb.getOne.mockResolvedValueOnce(
        makeCategoryEntity({ id: 'cat-A' }),
      );

      await expect(
        service.update('cat-A', { parentId: 'cat-A' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('remove() — delete conflicts', () => {
    it('throws ConflictException when category has child categories', async () => {
      db.catRepo.count.mockResolvedValueOnce(1);
      await expect(service.remove('cat-1')).rejects.toThrow(ConflictException);
    });

    it('sets error code CATEGORY_HAS_CHILDREN', async () => {
      db.catRepo.count.mockResolvedValueOnce(1);
      await expect(service.remove('cat-1')).rejects.toMatchObject({
        response: { code: 'CATEGORY_HAS_CHILDREN' },
      });
    });

    it('throws ConflictException when category has assigned products', async () => {
      db.catRepo.count.mockResolvedValueOnce(0);
      db.prodRepo.count.mockResolvedValueOnce(2);
      await expect(service.remove('cat-1')).rejects.toThrow(ConflictException);
    });

    it('sets error code CATEGORY_HAS_PRODUCTS', async () => {
      db.catRepo.count.mockResolvedValueOnce(0);
      db.prodRepo.count.mockResolvedValueOnce(1);
      await expect(service.remove('cat-1')).rejects.toMatchObject({
        response: { code: 'CATEGORY_HAS_PRODUCTS' },
      });
    });

    it('soft-deletes (UPDATE is_deleted=TRUE) when no conflicts exist', async () => {
      db.catRepo.count.mockResolvedValueOnce(0);
      db.prodRepo.count.mockResolvedValueOnce(0);

      await service.remove('cat-1');

      expect(db.catRepo.update).toHaveBeenCalledWith('cat-1', {
        isDeleted: true,
        updatedAt: expect.any(Date),
      });
    });

    it('throws NotFoundException when category does not exist', async () => {
      db.catRepo._qb.getOne.mockResolvedValueOnce(null);
      await expect(service.remove('ghost')).rejects.toThrow(NotFoundException);
    });
  });

  describe('list()', () => {
    it('returns paginated result with correct structure', async () => {
      db.catRepo._qb.getManyAndCount.mockResolvedValueOnce([
        [makeCategoryEntity({ id: '1' }), makeCategoryEntity({ id: '2' })],
        2,
      ]);

      const result = await service.list({ page: 1, limit: 10 });

      expect(result.items).toHaveLength(2);
      expect(result.pagination.total).toBe(2);
      expect(result.pagination.totalPages).toBe(1);
    });

    it('caps limit at 200', async () => {
      await service.list({ limit: 9999 });
      expect(db.catRepo._qb.take).toHaveBeenCalledWith(200);
    });

    it('filters by parentId = "root" (top-level only)', async () => {
      await service.list({ parentId: 'root' });
      expect(db.catRepo._qb.andWhere).toHaveBeenCalledWith(
        'c.parentId IS NULL',
      );
    });
  });

  describe('update() — promote to root (parentId: null)', () => {
    it('calls updateSubtreeDepths with depth=0 when promoting to root', async () => {
      const existing = makeCategoryEntity({
        id: 'cat-deep',
        parentId: 'some-parent',
        depth: 2,
      });
      db.catRepo._qb.getOne
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce({ ...existing, parentId: null, depth: 0 });

      const result = await service.update('cat-deep', { parentId: null });

      expect(result.depth).toBe(0);
      expect(result.parent_id).toBeNull();
    });

    it('sets depth=0 on the promoted category', async () => {
      const existing = makeCategoryEntity({
        id: 'cat-deep',
        parentId: 'p',
        depth: 2,
      });
      db.catRepo._qb.getOne
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce({ ...existing, parentId: null, depth: 0 });

      const result = await service.update('cat-deep', { parentId: null });
      expect(result.depth).toBe(0);
    });
  });

  describe('create() — race: DB unique_violation (23505) → 409', () => {
    it('converts Postgres 23505 during INSERT into ConflictException', async () => {
      const pgUniqueViolation = Object.assign(new Error('duplicate key'), {
        code: '23505',
      });
      db.catRepo.save.mockRejectedValueOnce(pgUniqueViolation);

      await expect(service.create({ name: 'Electronics' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('sets error code CATEGORY_SLUG_CONFLICT for 23505 during INSERT', async () => {
      const pgUniqueViolation = Object.assign(new Error('duplicate key'), {
        code: '23505',
      });
      db.catRepo.save.mockRejectedValueOnce(pgUniqueViolation);

      await expect(
        service.create({ name: 'Electronics' }),
      ).rejects.toMatchObject({
        response: { code: 'CATEGORY_SLUG_CONFLICT' },
      });
    });

    it('re-throws non-23505 DB errors unchanged', async () => {
      const dbError = Object.assign(new Error('connection lost'), {
        code: '08006',
      });
      db.catRepo.save.mockRejectedValueOnce(dbError);

      await expect(
        service.create({ name: 'Electronics' }),
      ).rejects.toMatchObject({
        message: 'connection lost',
      });
    });
  });

  describe('update() — race: DB unique_violation (23505) → 409', () => {
    it('converts Postgres 23505 during UPDATE into ConflictException', async () => {
      const pgUniqueViolation = Object.assign(new Error('duplicate key'), {
        code: '23505',
      });
      db.catRepo.update.mockRejectedValueOnce(pgUniqueViolation);

      await expect(
        service.update('cat-1', { name: 'Electronics 2' }),
      ).rejects.toThrow(ConflictException);
    });

    it('sets error code CATEGORY_SLUG_CONFLICT for 23505 during UPDATE', async () => {
      const pgUniqueViolation = Object.assign(new Error('duplicate key'), {
        code: '23505',
      });
      db.catRepo.update.mockRejectedValueOnce(pgUniqueViolation);

      await expect(
        service.update('cat-1', { name: 'X' }),
      ).rejects.toMatchObject({
        response: { code: 'CATEGORY_SLUG_CONFLICT' },
      });
    });
  });
});
