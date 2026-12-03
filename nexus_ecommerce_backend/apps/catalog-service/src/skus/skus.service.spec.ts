import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { SkusService } from './skus.service.js';
import { ProductSkuEntity } from '../database/entities/product-sku.entity.js';
import { ProductImageEntity } from '../database/entities/product-image.entity.js';

const SKU_A = '11111111-1111-4111-a111-111111111111';
const SKU_B = '22222222-2222-4222-b222-222222222222';

function makeSkuEntity(
  overrides: Partial<{
    id: string;
    productId: string;
    skuCode: string;
    price: string | number;
    compareAtPrice: string | number | null;
    attributes: Record<string, unknown>;
    isActive: boolean;
    isDeleted: boolean;
    productStatus: string;
    productIsDeleted: boolean;
    productName: string;
  }> = {},
) {
  const productId = overrides.productId ?? 'prod-1';
  return {
    id: overrides.id ?? SKU_A,
    productId,
    skuCode: overrides.skuCode ?? 'TEST-SKU-001',
    price: overrides.price ?? '33990000',
    compareAtPrice: overrides.compareAtPrice ?? null,
    attributes: overrides.attributes ?? { color: 'Black' },
    isActive: overrides.isActive ?? true,
    isDeleted: overrides.isDeleted ?? false,
    product: {
      id: productId,
      name: overrides.productName ?? 'iPhone 15 Pro Max',
      status: overrides.productStatus ?? 'ACTIVE',
      isDeleted: overrides.productIsDeleted ?? false,
    },
  };
}

function makeDb() {
  const skuQb = {
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue([]),
  };
  const skuRepo = {
    createQueryBuilder: vi.fn().mockReturnValue(skuQb),
  };
  const imageRepo = {
    find: vi.fn().mockResolvedValue([]),
  };
  const getRepository = vi.fn((entity) => {
    if (entity === ProductSkuEntity) return skuRepo;
    if (entity === ProductImageEntity) return imageRepo;
    return {};
  });
  return {
    getRepository,
    skuQb,
    skuRepo,
    imageRepo,
  } as unknown as DataSource & {
    skuQb: typeof skuQb;
    skuRepo: typeof skuRepo;
    imageRepo: typeof imageRepo;
  };
}

describe('SkusService', () => {
  let service: SkusService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(async () => {
    db = makeDb();
    const module: TestingModule = await Test.createTestingModule({
      providers: [SkusService, { provide: DataSource, useValue: db }],
    }).compile();
    service = module.get(SkusService);
  });

  describe('Case 1 — SKU not found in DB', () => {
    it('returns found=false, sellable=false, reason=SKU_NOT_FOUND', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([]);

      const result = await service.verify([SKU_A]);

      expect(result.results[0]).toMatchObject({
        skuId: SKU_A,
        found: false,
        sellable: false,
        reason: 'SKU_NOT_FOUND',
      });
    });

    it('does NOT include price when SKU is not found', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([]);
      const result = await service.verify([SKU_A]);
      expect(result.results[0].price).toBeUndefined();
    });
  });

  describe('Case 2 — SKU is soft-deleted (sku_is_deleted=true)', () => {
    it('treats soft-deleted SKU same as not found', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, isDeleted: true }),
      ]);

      const result = await service.verify([SKU_A]);

      expect(result.results[0]).toMatchObject({
        found: false,
        sellable: false,
        reason: 'SKU_NOT_FOUND',
      });
    });

    it('does NOT include price for soft-deleted SKU', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, isDeleted: true }),
      ]);
      const result = await service.verify([SKU_A]);
      expect(result.results[0].price).toBeUndefined();
    });
  });

  describe('Case 3 — Product is soft-deleted (product_is_deleted=true)', () => {
    it('treats product-deleted SKU as not found', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, productIsDeleted: true }),
      ]);

      const result = await service.verify([SKU_A]);

      expect(result.results[0]).toMatchObject({
        found: false,
        sellable: false,
        reason: 'SKU_NOT_FOUND',
      });
    });

    it('does NOT include price when product is deleted', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, productIsDeleted: true }),
      ]);
      const result = await service.verify([SKU_A]);
      expect(result.results[0].price).toBeUndefined();
    });
  });

  describe('Case 4 — Product status is DRAFT/INACTIVE/ARCHIVED (not ACTIVE)', () => {
    for (const status of ['DRAFT', 'INACTIVE', 'ARCHIVED']) {
      it(`status=${status} → found=true, sellable=false, reason=PRODUCT_NOT_ACTIVE`, async () => {
        db.skuQb.getMany.mockResolvedValueOnce([
          makeSkuEntity({ id: SKU_A, productStatus: status }),
        ]);

        const result = await service.verify([SKU_A]);

        expect(result.results[0]).toMatchObject({
          found: true,
          sellable: false,
          reason: 'PRODUCT_NOT_ACTIVE',
        });
      });

      it(`does NOT include price when product status=${status}`, async () => {
        db.skuQb.getMany.mockResolvedValueOnce([
          makeSkuEntity({ id: SKU_A, productStatus: status }),
        ]);
        const result = await service.verify([SKU_A]);
        expect(result.results[0].price).toBeUndefined();
      });
    }
  });

  describe('Case 5 — SKU is_active=false (product ACTIVE but SKU disabled)', () => {
    it('returns found=true, sellable=false, reason=SKU_INACTIVE', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, isActive: false }),
      ]);

      const result = await service.verify([SKU_A]);

      expect(result.results[0]).toMatchObject({
        found: true,
        sellable: false,
        reason: 'SKU_INACTIVE',
      });
    });

    it('does NOT include price when SKU is inactive', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, isActive: false }),
      ]);
      const result = await service.verify([SKU_A]);
      expect(result.results[0].price).toBeUndefined();
    });
  });

  describe('Case 6 — Fully sellable SKU', () => {
    it('returns sellable=true with price, skuCode, productName, attributes', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({
          id: SKU_A,
          productId: 'prod-apple',
          price: '33990000',
          skuCode: 'APPLE-IP15-BLK',
          productName: 'iPhone 15 Pro Max',
          attributes: { color: 'Black Titanium' },
        }),
      ]);
      db.imageRepo.find.mockResolvedValueOnce([
        {
          productId: 'prod-apple',
          url: 'https://cdn.test/img.jpg',
          isPrimary: true,
        },
      ]);

      const result = await service.verify([SKU_A]);
      const item = result.results[0];
      expect(item).toMatchObject({
        skuId: SKU_A,
        found: true,
        sellable: true,
        skuCode: 'APPLE-IP15-BLK',
        price: 33990000,
        currency: 'VND',
        productName: 'iPhone 15 Pro Max',
        primaryImageUrl: 'https://cdn.test/img.jpg',
        attributes: { color: 'Black Titanium' },
      });
      expect(item.reason).toBeUndefined();
    });

    it('includes compareAtPrice when set', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({
          id: SKU_A,
          price: '25000000',
          compareAtPrice: '33990000',
        }),
      ]);
      const result = await service.verify([SKU_A]);
      expect(result.results[0].compareAtPrice).toBe(33990000);
    });

    it('omits compareAtPrice when null', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A, compareAtPrice: null }),
      ]);
      const result = await service.verify([SKU_A]);
      expect(result.results[0].compareAtPrice).toBeUndefined();
    });

    it('does NOT include inventory/stock data', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([makeSkuEntity({ id: SKU_A })]);
      const result = await service.verify([SKU_A]);
      const item = result.results[0] as unknown as Record<string, unknown>;
      expect(item['stock']).toBeUndefined();
      expect(item['quantity']).toBeUndefined();
      expect(item['inventory']).toBeUndefined();
    });
  });

  describe('Case 7 — Duplicate input IDs', () => {
    it('deduplicates input and returns each SKU once', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A }),
        makeSkuEntity({ id: SKU_B }),
      ]);

      const result = await service.verify([SKU_A, SKU_A, SKU_B]);

      expect(result.results).toHaveLength(2);
      expect(result.results.map((r) => r.skuId)).toEqual([SKU_A, SKU_B]);
    });

    it('summary.requested reflects deduplicated count', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A }),
        makeSkuEntity({ id: SKU_B }),
      ]);

      const result = await service.verify([SKU_A, SKU_A, SKU_B]);
      expect(result.summary.requested).toBe(2);
    });

    it('uses a single DB query regardless of input length', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([makeSkuEntity({ id: SKU_A })]);

      await service.verify([SKU_A, SKU_A, SKU_A]);

      expect(db.skuQb.getMany).toHaveBeenCalledOnce();
    });
  });

  describe('summary counts', () => {
    it('counts sellable and notSellable correctly in a mixed batch', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_A }),
        makeSkuEntity({ id: SKU_B, productStatus: 'DRAFT' }),
      ]);

      const result = await service.verify([SKU_A, SKU_B]);

      expect(result.summary).toMatchObject({
        requested: 2,
        sellable: 1,
        notSellable: 1,
      });
    });
  });

  describe('response order', () => {
    it('preserves input order even if DB returns rows in different order', async () => {
      db.skuQb.getMany.mockResolvedValueOnce([
        makeSkuEntity({ id: SKU_B }),
        makeSkuEntity({ id: SKU_A }),
      ]);

      const result = await service.verify([SKU_A, SKU_B]);

      expect(result.results[0].skuId).toBe(SKU_A);
      expect(result.results[1].skuId).toBe(SKU_B);
    });
  });
});
