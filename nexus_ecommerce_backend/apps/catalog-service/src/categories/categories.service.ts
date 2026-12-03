import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { slugify } from '../common/slug.util.js';
import { CategoryEntity } from '../database/entities/category.entity.js';
import { ProductEntity } from '../database/entities/product.entity.js';
import { OutboxService } from '../messaging/outbox.service.js';

export const MAX_CATEGORY_DEPTH = 3;

export interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parent_id: string | null;
  depth: number;
  sort_order: number;
  is_deleted: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ListCategoriesOptions {
  parentId?: string | 'root';
  search?: string;
  sortBy?: 'name' | 'sort_order' | 'created_at';
  sortDir?: 'ASC' | 'DESC';
  page?: number;
  limit?: number;
  activeOnly?: boolean;
}

export interface CreateCategoryInput {
  name: string;
  slug?: string;
  description?: string;
  parentId?: string;
  sortOrder?: number;
}

export interface UpdateCategoryInput {
  name?: string;
  slug?: string;
  description?: string;
  parentId?: string | null;
  sortOrder?: number;
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly db: DataSource,
    private readonly outbox: OutboxService,
  ) {}

  private mapEntityToRow(entity: CategoryEntity): CategoryRow {
    return {
      id: entity.id,
      name: entity.name,
      slug: entity.slug,
      description: entity.description,
      parent_id: entity.parentId,
      depth: entity.depth,
      sort_order: entity.sortOrder,
      is_deleted: entity.isDeleted,
      created_at: entity.createdAt,
      updated_at: entity.updatedAt,
    };
  }

  async resolveParentDepth(
    parentId: string | null,
    manager: EntityManager = this.db.manager,
  ): Promise<number> {
    if (!parentId) return -1;
    const parent = await manager.getRepository(CategoryEntity).findOne({
      where: { id: parentId, isDeleted: false },
      select: { depth: true },
    });
    if (!parent) {
      throw new NotFoundException({
        code: 'CATEGORY_PARENT_NOT_FOUND',
        message: `Parent category ${parentId} does not exist.`,
      });
    }
    return parent.depth;
  }

  async wouldCreateCycle(
    childId: string,
    ancestorId: string,
    manager: EntityManager = this.db.manager,
  ): Promise<boolean> {
    if (childId === ancestorId) return true;
    let currentId: string | null = ancestorId;
    const visited = new Set<string>();
    while (currentId) {
      if (currentId === childId) return true;
      if (visited.has(currentId)) return true;
      visited.add(currentId);
      const parent = await manager
        .getRepository(CategoryEntity)
        .createQueryBuilder('c')
        .select(['c.id', 'c.parentId'])
        .where('c.id = :id AND c.isDeleted = FALSE', { id: currentId })
        .getOne();
      currentId = parent?.parentId ?? null;
    }
    return false;
  }

  async isSlugTaken(
    slug: string,
    excludeId?: string,
    manager: EntityManager = this.db.manager,
  ): Promise<boolean> {
    const qb = manager
      .getRepository(CategoryEntity)
      .createQueryBuilder('c')
      .where('c.slug = :slug AND c.isDeleted = FALSE', { slug });
    if (excludeId) qb.andWhere('c.id <> :excludeId', { excludeId });
    const count = await qb.getCount();
    return count > 0;
  }

  async list(opts: ListCategoriesOptions = {}) {
    const {
      parentId,
      search,
      sortBy = 'sort_order',
      sortDir = 'ASC',
      page = 1,
      limit = 50,
      activeOnly = true,
    } = opts;

    const safeSortBy =
      { name: 'c.name', sort_order: 'c.sortOrder', created_at: 'c.createdAt' }[
        sortBy
      ] ?? 'c.sortOrder';
    const safeSortDir = sortDir === 'DESC' ? 'DESC' : 'ASC';
    const safeLimit = Math.min(200, Math.max(1, limit));
    const offset = (Math.max(1, page) - 1) * safeLimit;

    const qb = this.db.getRepository(CategoryEntity).createQueryBuilder('c');
    if (activeOnly) qb.andWhere('c.isDeleted = FALSE');
    if (parentId === 'root') qb.andWhere('c.parentId IS NULL');
    else if (parentId) qb.andWhere('c.parentId = :parentId', { parentId });
    if (search?.trim()) {
      qb.andWhere('(c.name ILIKE :search OR c.slug ILIKE :search)', {
        search: `%${search.trim()}%`,
      });
    }

    const [entities, total] = await qb
      .orderBy(safeSortBy, safeSortDir)
      .skip(offset)
      .take(safeLimit)
      .getManyAndCount();

    return {
      items: entities.map((c) => this.mapEntityToRow(c)),
      pagination: {
        page: Math.max(1, page),
        limit: safeLimit,
        total,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  async stats() {
    const [row] = await this.db.query(`
      SELECT
        COUNT(*) FILTER (WHERE c.is_deleted = FALSE)::int AS total_categories,
        COUNT(*) FILTER (WHERE c.is_deleted = FALSE AND EXISTS (
          SELECT 1 FROM catalog.products p
          WHERE p.category_id = c.id AND p.is_deleted = FALSE
        ))::int AS active_categories,
        COUNT(*) FILTER (WHERE c.is_deleted = FALSE AND NOT EXISTS (
          SELECT 1 FROM catalog.products p
          WHERE p.category_id = c.id AND p.is_deleted = FALSE
        ))::int AS empty_categories,
        (
          SELECT COUNT(*)::int FROM catalog.products p
          WHERE p.is_deleted = FALSE AND p.category_id IS NOT NULL
        ) AS total_products_linked
      FROM catalog.categories c
    `);
    return {
      total_categories: Number(row?.total_categories ?? 0),
      active_categories: Number(row?.active_categories ?? 0),
      empty_categories: Number(row?.empty_categories ?? 0),
      total_products_linked: Number(row?.total_products_linked ?? 0),
    };
  }

  async findOne(
    id: string,
    activeOnly = true,
    manager: EntityManager = this.db.manager,
  ): Promise<CategoryRow> {
    const qb = manager
      .getRepository(CategoryEntity)
      .createQueryBuilder('c')
      .where('c.id = :id', { id });
    if (activeOnly) qb.andWhere('c.isDeleted = FALSE');
    const entity = await qb.getOne();
    if (!entity) {
      throw new NotFoundException({
        code: 'CATEGORY_NOT_FOUND',
        message: 'Category not found.',
      });
    }
    return this.mapEntityToRow(entity);
  }

  async create(input: CreateCategoryInput): Promise<CategoryRow> {
    const slug = input.slug ?? slugify(input.name);
    if (!slug) {
      throw new BadRequestException({
        code: 'INVALID_SLUG',
        message: 'Could not generate a valid slug from the given name.',
      });
    }

    return this.db.transaction(async (manager) => {
      if (await this.isSlugTaken(slug, undefined, manager)) {
        throw new ConflictException({
          code: 'CATEGORY_SLUG_CONFLICT',
          message: `Slug "${slug}" is already in use by another category.`,
        });
      }

      const parentDepth = await this.resolveParentDepth(
        input.parentId ?? null,
        manager,
      );
      const depth = parentDepth + 1;
      if (depth > MAX_CATEGORY_DEPTH) {
        throw new BadRequestException({
          code: 'CATEGORY_DEPTH_EXCEEDED',
          message: `Maximum category depth is ${MAX_CATEGORY_DEPTH}. The chosen parent is already at depth ${parentDepth}.`,
          details: {
            maxDepth: MAX_CATEGORY_DEPTH,
            parentDepth,
            attemptedDepth: depth,
          },
        });
      }

      try {
        const repo = manager.getRepository(CategoryEntity);
        const entity = repo.create({
          id: randomUUID(),
          name: input.name,
          slug,
          description: input.description ?? null,
          parentId: input.parentId ?? null,
          depth,
          sortOrder: input.sortOrder ?? 0,
        });
        const saved = await repo.save(entity);

        await this.outbox.enqueue(manager, {
          eventType: 'CategoryCreated',
          eventVersion: 1,
          aggregateType: 'Category',
          aggregateId: saved.id,
          payload: {
            categoryId: saved.id,
            parentId: saved.parentId,
            name: saved.name,
            slug: saved.slug,
            depth: saved.depth,
            occurredAt: new Date().toISOString(),
          },
        });

        return this.mapEntityToRow(saved);
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException({
            code: 'CATEGORY_SLUG_CONFLICT',
            message: `Slug "${slug}" is already in use by another category.`,
          });
        }
        throw err;
      }
    });
  }

  async update(id: string, input: UpdateCategoryInput): Promise<CategoryRow> {
    return this.db.transaction(async (manager) => {
      const existing = await this.findOne(id, true, manager);

      if (input.slug !== undefined && input.slug !== existing.slug) {
        if (await this.isSlugTaken(input.slug, id, manager)) {
          throw new ConflictException({
            code: 'CATEGORY_SLUG_CONFLICT',
            message: `Slug "${input.slug}" is already in use by another category.`,
          });
        }
      }

      if ('parentId' in input && input.parentId !== existing.parent_id) {
        if (input.parentId === null) {
          await this.updateSubtreeDepths(id, 0, manager);
        } else if (input.parentId !== undefined) {
          if (await this.wouldCreateCycle(id, input.parentId, manager)) {
            throw new BadRequestException({
              code: 'CATEGORY_CYCLE_DETECTED',
              message:
                'Setting this parent would create a circular reference in the category tree.',
            });
          }
          const parentDepth = await this.resolveParentDepth(
            input.parentId,
            manager,
          );
          const newDepth = parentDepth + 1;
          if (newDepth > MAX_CATEGORY_DEPTH) {
            throw new BadRequestException({
              code: 'CATEGORY_DEPTH_EXCEEDED',
              message: `Maximum category depth is ${MAX_CATEGORY_DEPTH}. The chosen parent is at depth ${parentDepth}.`,
              details: {
                maxDepth: MAX_CATEGORY_DEPTH,
                parentDepth,
                attemptedDepth: newDepth,
              },
            });
          }
          await this.updateSubtreeDepths(id, newDepth, manager);
        }
      }

      const changedFields: string[] = [];
      const patch: Partial<CategoryEntity> = { updatedAt: new Date() };
      if (input.name !== undefined) {
        patch.name = input.name;
        changedFields.push('name');
      }
      if (input.slug !== undefined) {
        patch.slug = input.slug;
        changedFields.push('slug');
      }
      if (input.description !== undefined) {
        patch.description = input.description;
        changedFields.push('description');
      }
      if ('parentId' in input) {
        patch.parentId = input.parentId ?? null;
        changedFields.push('parentId');
      }
      if (input.sortOrder !== undefined) {
        patch.sortOrder = input.sortOrder;
        changedFields.push('sortOrder');
      }

      try {
        await manager.getRepository(CategoryEntity).update(id, patch);
        if (changedFields.length > 0) {
          await this.outbox.enqueue(manager, {
            eventType: 'CategoryUpdated',
            eventVersion: 1,
            aggregateType: 'Category',
            aggregateId: id,
            payload: {
              categoryId: id,
              changedFields,
              occurredAt: new Date().toISOString(),
            },
          });
        }
        return await this.findOne(id, false, manager);
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictException({
            code: 'CATEGORY_SLUG_CONFLICT',
            message: 'Slug is already in use by another category.',
          });
        }
        throw err;
      }
    });
  }

  private async updateSubtreeDepths(
    rootId: string,
    rootDepth: number,
    manager: EntityManager = this.db.manager,
  ): Promise<void> {
    const repo = manager.getRepository(CategoryEntity);

    await repo
      .createQueryBuilder()
      .update(CategoryEntity)
      .set({ depth: rootDepth, updatedAt: new Date() })
      .where('id = :id', { id: rootId })
      .execute();

    let currentParents = [rootId];
    let currentDepth = rootDepth;

    while (currentParents.length > 0) {
      currentDepth += 1;
      const children = await repo
        .createQueryBuilder('c')
        .select('c.id', 'id')
        .where('c.parentId IN (:...parentIds) AND c.isDeleted = FALSE', {
          parentIds: currentParents,
        })
        .getRawMany<{ id: string }>();

      if (children.length === 0) break;

      const childIds = children.map((c) => c.id);
      await repo
        .createQueryBuilder()
        .update(CategoryEntity)
        .set({ depth: currentDepth, updatedAt: new Date() })
        .where('id IN (:...childIds)', { childIds })
        .execute();

      currentParents = childIds;
    }
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction(async (manager) => {
      await this.findOne(id, true, manager);

      const hasChildren = await manager.getRepository(CategoryEntity).count({
        where: { parentId: id, isDeleted: false },
      });
      if (hasChildren > 0) {
        throw new ConflictException({
          code: 'CATEGORY_HAS_CHILDREN',
          message:
            'Cannot delete a category that has child categories. Move or delete the children first.',
        });
      }

      const hasProducts = await manager.getRepository(ProductEntity).count({
        where: { categoryId: id, isDeleted: false },
      });
      if (hasProducts > 0) {
        throw new ConflictException({
          code: 'CATEGORY_HAS_PRODUCTS',
          message:
            'Cannot delete a category that has products assigned to it. Reassign or delete the products first.',
        });
      }

      await manager.getRepository(CategoryEntity).update(id, {
        isDeleted: true,
        updatedAt: new Date(),
      });

      await this.outbox.enqueue(manager, {
        eventType: 'CategoryDeleted',
        eventVersion: 1,
        aggregateType: 'Category',
        aggregateId: id,
        payload: {
          categoryId: id,
          occurredAt: new Date().toISOString(),
        },
      });
    });
  }
}
