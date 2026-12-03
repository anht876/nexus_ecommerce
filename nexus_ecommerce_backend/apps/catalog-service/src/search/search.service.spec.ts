import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SearchService } from './search.service.js';
import { ProductCatalogProjectionEntity } from '../database/entities/product-catalog-projection.entity.js';

function makeDb(total = 0, items: any[] = []) {
  const qb = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    getRawOne: vi.fn().mockResolvedValue({ total: String(total) }),
    getRawMany: vi.fn().mockResolvedValue(items),
  };
  const repo = {
    createQueryBuilder: vi.fn().mockReturnValue(qb),
  };
  const getRepository = vi.fn().mockReturnValue(repo);
  return { getRepository, repo, qb } as unknown as DataSource & {
    repo: typeof repo;
    qb: typeof qb;
  };
}

describe('SearchService — NEX-CAT-05', () => {
  let service: SearchService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(async () => {
    db = makeDb();
    const module: TestingModule = await Test.createTestingModule({
      providers: [SearchService, { provide: DataSource, useValue: db }],
    }).compile();
    service = module.get(SearchService);
  });

  describe('searchProducts() — price range validation', () => {
    it('throws BadRequestException when minPrice > maxPrice', async () => {
      await expect(
        service.searchProducts({ minPrice: 100, maxPrice: 50 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('uses code SEARCH_PRICE_RANGE_INVALID', async () => {
      await expect(
        service.searchProducts({ minPrice: 100, maxPrice: 50 }),
      ).rejects.toMatchObject({
        response: { code: 'SEARCH_PRICE_RANGE_INVALID' },
      });
    });

    it('does not touch the database when the range is invalid', async () => {
      await expect(
        service.searchProducts({ minPrice: 100, maxPrice: 50 }),
      ).rejects.toThrow();
      expect(db.getRepository).not.toHaveBeenCalled();
    });

    it('allows minPrice == maxPrice', async () => {
      await expect(
        service.searchProducts({ minPrice: 100, maxPrice: 100 }),
      ).resolves.toBeDefined();
    });
  });

  describe('searchProducts() — public status visibility', () => {
    it('always adds product_status = ACTIVE to the SQL', async () => {
      await service.searchProducts({});
      expect(db.qb.andWhere).toHaveBeenCalledWith("p.productStatus = 'ACTIVE'");
    });

    it('rejects a non-ACTIVE status filter', async () => {
      await expect(
        service.searchProducts({ status: 'DRAFT' }),
      ).rejects.toMatchObject({
        response: { code: 'SEARCH_STATUS_NOT_PUBLIC' },
      });
    });

    it('never emits product_status = DRAFT / INACTIVE / ARCHIVED in any query', async () => {
      await service.searchProducts({});
      const whereCalls = [
        ...db.qb.where.mock.calls,
        ...db.qb.andWhere.mock.calls,
      ];
      for (const [clause] of whereCalls) {
        expect(clause).not.toMatch(
          /productStatus\s*=\s*['"]?(DRAFT|INACTIVE|ARCHIVED)['"]?/i,
        );
      }
    });

    it('accepts status=ACTIVE without changing the SQL', async () => {
      await service.searchProducts({ status: 'ACTIVE' });
      expect(db.qb.andWhere).toHaveBeenCalledWith("p.productStatus = 'ACTIVE'");
    });
  });

  describe('searchProducts() — pagination caps', () => {
    it('caps limit at 100', async () => {
      const result = await service.searchProducts({ limit: 500 });
      expect(result.pagination.limit).toBe(100);
      expect(db.qb.limit).toHaveBeenCalledWith(100);
    });

    it('defaults limit to 20', async () => {
      const result = await service.searchProducts({});
      expect(result.pagination.limit).toBe(20);
      expect(db.qb.limit).toHaveBeenCalledWith(20);
    });

    it('defaults page to 1', async () => {
      const result = await service.searchProducts({});
      expect(result.pagination.page).toBe(1);
      expect(db.qb.offset).toHaveBeenCalledWith(0);
    });
  });

  describe('searchProducts() — empty result', () => {
    it('returns empty items and total=0', async () => {
      const result = await service.searchProducts({ q: 'no-such-product' });
      expect(result.items).toEqual([]);
      expect(result.pagination.total).toBe(0);
      expect(result.pagination.totalPages).toBe(0);
    });
  });

  describe('searchProducts() — sorting allow-list', () => {
    it.each([
      ['relevance', 'popularity_score', 'DESC'],
      ['popularity', 'popularity_score', 'DESC'],
      ['price', 'min_price', 'ASC'],
      ['name', 'product_name', 'ASC'],
      ['createdAt', 'projected_at', 'DESC'],
    ] as const)(
      'maps sortBy=%s to a whitelisted column %s and default direction %s',
      async (sortBy, expectedColumn, expectedDirection) => {
        await service.searchProducts({ sortBy });
        expect(db.qb.orderBy).toHaveBeenCalledWith(
          expectedColumn,
          expectedDirection,
        );
      },
    );

    it('falls back to popularity_score for an unknown sortBy (defence in depth)', async () => {
      await service.searchProducts({ sortBy: 'drop-table; --' as never });
      expect(db.qb.orderBy).toHaveBeenCalledWith('popularity_score', 'DESC');
    });

    it('honours an explicit sortOrder override', async () => {
      await service.searchProducts({ sortBy: 'price', sortOrder: 'DESC' });
      expect(db.qb.orderBy).toHaveBeenCalledWith('min_price', 'DESC');
    });
  });

  describe('discoveryProducts()', () => {
    it('defaults to POPULAR mode', async () => {
      const result = await service.discoveryProducts({});
      expect(result.mode).toBe('POPULAR');
    });

    it('POPULAR orders by popularity_score DESC, projected_at DESC', async () => {
      await service.discoveryProducts({ mode: 'POPULAR' });
      expect(db.qb.orderBy).toHaveBeenCalledWith('popularity_score', 'DESC');
      expect(db.qb.addOrderBy).toHaveBeenCalledWith('projected_at', 'DESC');
    });

    it('AUCTION_ENDING_SOON filters auction_ends_at > NOW() and orders by soonest end', async () => {
      await service.discoveryProducts({ mode: 'AUCTION_ENDING_SOON' });
      expect(db.qb.andWhere).toHaveBeenCalledWith('p.auctionEndsAt > NOW()');
      expect(db.qb.orderBy).toHaveBeenCalledWith('auction_ends_at', 'ASC');
    });

    it('never queries Auction or Commerce DB', async () => {
      await service.discoveryProducts({ mode: 'AUCTION_ENDING_SOON' });
      expect(db.getRepository).toHaveBeenCalledWith(
        ProductCatalogProjectionEntity,
      );
    });
  });
});
