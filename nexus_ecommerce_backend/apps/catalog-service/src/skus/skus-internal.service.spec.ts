import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SkusInternalService } from './skus-internal.service.js';

const SKU_ID = '33333333-3333-4333-8333-333333333331';
const PRODUCT_ID = '22222222-2222-4222-8222-222222222222';
const SELLER_ID = '10000000-0000-4000-8000-000000000003';

function makeSkuEntity(
  overrides: Partial<{
    id: string;
    skuCode: string;
    price: string;
    attributes: Record<string, unknown> | null;
    isActive: boolean;
    isDeleted: boolean;
    product: any;
  }> = {},
) {
  return {
    id: overrides.id ?? SKU_ID,
    skuCode: overrides.skuCode ?? 'SKU-001',
    price: overrides.price ?? '33990000.00',
    attributes:
      overrides.attributes === undefined
        ? { color: 'Black', storage: '256GB' }
        : overrides.attributes,
    isActive: overrides.isActive ?? true,
    isDeleted: overrides.isDeleted ?? false,
    product:
      overrides.product !== undefined
        ? overrides.product
        : {
            id: PRODUCT_ID,
            name: 'iPhone 15 Pro Max 256GB',
            status: 'ACTIVE',
            isDeleted: false,
            sellerId: SELLER_ID,
          },
  };
}

function makeDb(defaultSku: any = null) {
  const qb = {
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    getOne: vi.fn().mockResolvedValue(defaultSku),
  };
  const repo = {
    createQueryBuilder: vi.fn().mockReturnValue(qb),
    findOne: vi.fn().mockResolvedValue({
      id: 'image-1',
      url: 'https://cdn.example.test/product.jpg',
      sortOrder: 0,
      isPrimary: true,
    }),
  };
  const getRepository = vi.fn().mockReturnValue(repo);
  return { getRepository, qb, repo } as unknown as DataSource & {
    qb: typeof qb;
    repo: typeof repo;
  };
}

describe('SkusInternalService', () => {
  let service: SkusInternalService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(async () => {
    db = makeDb(makeSkuEntity());
    const module: TestingModule = await Test.createTestingModule({
      providers: [SkusInternalService, { provide: DataSource, useValue: db }],
    }).compile();
    service = module.get(SkusInternalService);
  });

  it('returns ACTIVE snapshot with full contract shape', async () => {
    const result = await service.getActiveSkuSnapshot(SKU_ID);

    expect(result).toEqual({
      skuId: SKU_ID,
      status: 'ACTIVE',
      unitPriceAmount: '33990000',
      currencyCode: 'VND',
      productSnapshot: {
        productId: PRODUCT_ID,
        shopId: SELLER_ID,
        name: 'iPhone 15 Pro Max 256GB',
        skuCode: 'SKU-001',
        skuAttributes: { color: 'Black', storage: '256GB' },
        imageUrl: 'https://cdn.example.test/product.jpg',
        thumbnailUrl: 'https://cdn.example.test/product.jpg',
      },
    });
    expect(result).not.toHaveProperty('availableStock');
    expect(result.productSnapshot).not.toHaveProperty('availableStock');
  });

  it('strips trailing decimal from NUMERIC price', async () => {
    db.qb.getOne.mockResolvedValueOnce(makeSkuEntity({ price: '15990000.50' }));
    const result = await service.getActiveSkuSnapshot(SKU_ID);
    expect(result.unitPriceAmount).toBe('15990000');
  });

  it('returns INACTIVE when SKU is disabled', async () => {
    db.qb.getOne.mockResolvedValueOnce(makeSkuEntity({ isActive: false }));
    const result = await service.getActiveSkuSnapshot(SKU_ID);
    expect(result.status).toBe('INACTIVE');
  });

  it.each(['DRAFT', 'INACTIVE', 'ARCHIVED'])(
    'returns INACTIVE when product status is %s',
    async (status) => {
      db.qb.getOne.mockResolvedValueOnce(
        makeSkuEntity({
          product: {
            id: PRODUCT_ID,
            name: 'P',
            status,
            isDeleted: false,
            sellerId: SELLER_ID,
          },
        }),
      );
      const result = await service.getActiveSkuSnapshot(SKU_ID);
      expect(result.status).toBe('INACTIVE');
    },
  );

  it('throws SKU_NOT_FOUND when row is missing', async () => {
    db.qb.getOne.mockResolvedValueOnce(null);
    await expect(service.getActiveSkuSnapshot(SKU_ID)).rejects.toMatchObject({
      response: { code: 'SKU_NOT_FOUND' },
    });
  });

  it('throws SKU_NOT_FOUND when SKU is soft-deleted', async () => {
    db.qb.getOne.mockResolvedValueOnce(makeSkuEntity({ isDeleted: true }));
    await expect(service.getActiveSkuSnapshot(SKU_ID)).rejects.toMatchObject({
      response: { code: 'SKU_NOT_FOUND' },
    });
  });

  it('throws SKU_NOT_FOUND when product is soft-deleted', async () => {
    db.qb.getOne.mockResolvedValueOnce(
      makeSkuEntity({
        product: {
          id: PRODUCT_ID,
          name: 'P',
          status: 'ACTIVE',
          isDeleted: true,
          sellerId: SELLER_ID,
        },
      }),
    );
    await expect(service.getActiveSkuSnapshot(SKU_ID)).rejects.toMatchObject({
      response: { code: 'SKU_NOT_FOUND' },
    });
  });

  it('throws SKU_NOT_FOUND for non-UUID input without querying the DB', async () => {
    await expect(service.getActiveSkuSnapshot('not-a-uuid')).rejects.toThrow(
      NotFoundException,
    );
    expect(db.getRepository).not.toHaveBeenCalled();
  });

  it('omits shopId when seller_id is null (admin-owned product)', async () => {
    db.qb.getOne.mockResolvedValueOnce(
      makeSkuEntity({
        product: {
          id: PRODUCT_ID,
          name: 'P',
          status: 'ACTIVE',
          isDeleted: false,
          sellerId: null,
        },
      }),
    );
    const result = await service.getActiveSkuSnapshot(SKU_ID);
    expect(result.productSnapshot).not.toHaveProperty('shopId');
  });

  it('falls back to first product image when no primary image exists', async () => {
    db.repo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'image-2',
      url: 'https://cdn.example.test/product-first.jpg',
      sortOrder: 1,
      isPrimary: false,
    });

    const result = await service.getActiveSkuSnapshot(SKU_ID);

    expect(result.productSnapshot).toMatchObject({
      imageUrl: 'https://cdn.example.test/product-first.jpg',
      thumbnailUrl: 'https://cdn.example.test/product-first.jpg',
    });
    expect(db.repo.findOne).toHaveBeenNthCalledWith(1, {
      where: { productId: PRODUCT_ID, isPrimary: true },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    expect(db.repo.findOne).toHaveBeenNthCalledWith(2, {
      where: { productId: PRODUCT_ID },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
  });

  it('omits image fields when product has no image', async () => {
    db.repo.findOne.mockResolvedValue(null);
    const result = await service.getActiveSkuSnapshot(SKU_ID);
    expect(result.productSnapshot).not.toHaveProperty('imageUrl');
    expect(result.productSnapshot).not.toHaveProperty('thumbnailUrl');
  });

  it('returns empty object for skuAttributes when attributes is null', async () => {
    db.qb.getOne.mockResolvedValueOnce(makeSkuEntity({ attributes: null }));
    const result = await service.getActiveSkuSnapshot(SKU_ID);
    expect(result.productSnapshot.skuAttributes).toEqual({});
  });
});
