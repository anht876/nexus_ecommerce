import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext } from '@nestjs/common';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';

// ─── Guard overrides ──────────────────────────────────────────────────────────
// In controller unit tests we skip real auth — guards are verified separately.

const alwaysAllow = { canActivate: (_ctx: ExecutionContext) => true };

// ─── Helper ───────────────────────────────────────────────────────────────────

function makeMockService() {
  return {
    list: vi.fn().mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 0 },
    }),
    findOne: vi.fn().mockResolvedValue({
      id: 'cat-1',
      name: 'Electronics',
      slug: 'electronics',
      depth: 0,
    }),
    create: vi.fn().mockResolvedValue({
      id: 'cat-new',
      name: 'New',
      slug: 'new',
      depth: 0,
    }),
    update: vi.fn().mockResolvedValue({
      id: 'cat-1',
      name: 'Updated',
      slug: 'updated',
      depth: 0,
    }),
    remove: vi.fn().mockResolvedValue(undefined),
  };
}

// ─── CategoriesController ─────────────────────────────────────────────────────

describe('CategoriesController', () => {
  let controller: CategoriesController;
  let service: ReturnType<typeof makeMockService>;

  beforeEach(async () => {
    service = makeMockService();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CategoriesController],
      providers: [{ provide: CategoriesService, useValue: service }],
    })
      // Override guards: controller unit tests must not depend on JwtService/DB
      .overrideGuard(JwtAuthGuard)
      .useValue(alwaysAllow)
      .overrideGuard(PrivilegeGuard)
      .useValue(alwaysAllow)
      .compile();

    controller = module.get(CategoriesController);
  });

  // ── list ──────────────────────────────────────────────────────────────────

  describe('list()', () => {
    it('delegates to service.list with activeOnly=true', async () => {
      await controller.list({});
      expect(service.list).toHaveBeenCalledWith(
        expect.objectContaining({ activeOnly: true }),
      );
    });

    it('passes all query params to service.list', async () => {
      await controller.list({
        parentId: 'root',
        search: 'phone',
        sortBy: 'name',
        sortDir: 'DESC',
        page: 2,
        limit: 25,
      });
      expect(service.list).toHaveBeenCalledWith({
        parentId: 'root',
        search: 'phone',
        sortBy: 'name',
        sortDir: 'DESC',
        page: 2,
        limit: 25,
        activeOnly: true,
      });
    });

    it('returns the service result directly', async () => {
      const mockResult = {
        items: [{ id: '1' }],
        pagination: { total: 1 },
      };
      service.list.mockResolvedValueOnce(mockResult as any);
      const result = await controller.list({});
      expect(result).toEqual(mockResult);
    });
  });

  // ── findOne ───────────────────────────────────────────────────────────────

  describe('findOne()', () => {
    it('calls service.findOne with activeOnly=true', async () => {
      await controller.findOne('cat-1');
      expect(service.findOne).toHaveBeenCalledWith('cat-1', true);
    });

    it('propagates NotFoundException from service', async () => {
      const { NotFoundException } = await import('@nestjs/common');
      service.findOne.mockRejectedValueOnce(new NotFoundException());
      await expect(controller.findOne('ghost')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── create ────────────────────────────────────────────────────────────────

  describe('create()', () => {
    it('delegates to service.create with full DTO', async () => {
      const dto = {
        name: 'Phones',
        slug: 'phones',
        description: 'Mobile phones',
        sortOrder: 5,
      };
      await controller.create(dto);
      expect(service.create).toHaveBeenCalledWith(dto);
    });

    it('propagates ConflictException (duplicate slug) from service', async () => {
      const { ConflictException } = await import('@nestjs/common');
      service.create.mockRejectedValueOnce(
        new ConflictException({ code: 'CATEGORY_SLUG_CONFLICT' }),
      );
      await expect(controller.create({ name: 'Electronics' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('propagates BadRequestException (depth exceeded) from service', async () => {
      const { BadRequestException } = await import('@nestjs/common');
      service.create.mockRejectedValueOnce(
        new BadRequestException({ code: 'CATEGORY_DEPTH_EXCEEDED' }),
      );
      await expect(
        controller.create({ name: 'Too Deep', parentId: 'deep-parent' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── update ────────────────────────────────────────────────────────────────

  describe('update()', () => {
    it('delegates to service.update with id and dto', async () => {
      await controller.update('cat-1', { name: 'Updated Name' });
      expect(service.update).toHaveBeenCalledWith('cat-1', {
        name: 'Updated Name',
      });
    });

    it('propagates BadRequestException (cycle) from service', async () => {
      const { BadRequestException } = await import('@nestjs/common');
      service.update.mockRejectedValueOnce(
        new BadRequestException({ code: 'CATEGORY_CYCLE_DETECTED' }),
      );
      await expect(
        controller.update('cat-A', { parentId: 'cat-B' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── remove ────────────────────────────────────────────────────────────────

  describe('remove()', () => {
    it('delegates to service.remove', async () => {
      await controller.remove('cat-1');
      expect(service.remove).toHaveBeenCalledWith('cat-1');
    });

    it('propagates ConflictException (has children) from service', async () => {
      const { ConflictException } = await import('@nestjs/common');
      service.remove.mockRejectedValueOnce(
        new ConflictException({ code: 'CATEGORY_HAS_CHILDREN' }),
      );
      await expect(controller.remove('cat-1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('propagates ConflictException (has products) from service', async () => {
      const { ConflictException } = await import('@nestjs/common');
      service.remove.mockRejectedValueOnce(
        new ConflictException({ code: 'CATEGORY_HAS_PRODUCTS' }),
      );
      await expect(controller.remove('cat-1')).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
