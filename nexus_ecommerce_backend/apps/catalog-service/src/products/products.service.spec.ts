import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  ProductsService,
  ALLOWED_TRANSITIONS,
  CURRENCY,
  type ProductStatus,
} from './products.service.js';
import {
  CatalogConfigService,
  type ImagePolicy,
} from '../common/catalog-config.service.js';
import { ProductEntity } from '../database/entities/product.entity.js';
import { ProductSkuEntity } from '../database/entities/product-sku.entity.js';
import { ProductImageEntity } from '../database/entities/product-image.entity.js';
import { ProductStatusAuditEntity } from '../database/entities/product-status-audit.entity.js';
import { ProductActiveReferenceEntity } from '../database/entities/product-active-reference.entity.js';
import { ProductImageUploadService } from './product-image-upload.service.js';
import { OutboxService } from '../messaging/outbox.service.js';
import { FulfillmentInventoryClient } from './fulfillment-inventory.client.js';

function makeProduct(
  overrides: Partial<{
    id: string;
    status: string;
    sellerId: string | null;
    name: string;
  }> = {},
) {
  return {
    id: overrides.id ?? 'prod-1',
    name: overrides.name ?? 'iPhone 15',
    slug: 'iphone-15',
    description: null,
    descriptionHtml: null,
    brand: 'Apple',
    status: overrides.status ?? 'DRAFT',
    categoryId: null,
    sellerId:
      overrides.sellerId !== undefined ? overrides.sellerId : 'user-seller',
    isDeleted: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const SELLER_CTX = { userId: 'user-seller', isAdmin: false };
const ADMIN_CTX = { userId: 'user-admin', isAdmin: true };
const OTHER_CTX = { userId: 'user-other', isAdmin: false };

const DEFAULT_IMAGE_POLICY: ImagePolicy = {
  maxCount: 5,
  maxSizeBytes: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  allowExternalUrl: false,
  urlHostAllowlist: ['cdn.nexus.vn', 'storage.nexus.vn'],
  requireStorageKeyForManaged: false,
};

function createMockRepository() {
  const qb = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
  };
  return {
    findOne: vi.fn().mockResolvedValue(makeProduct()),
    findOneOrFail: vi.fn().mockResolvedValue(makeProduct()),
    find: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn((data: any) => ({ ...data, id: data.id ?? 'entity-id' })),
    save: vi.fn(async (entity: any) => ({
      ...entity,
      id: entity.id ?? 'saved-id',
    })),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: vi.fn().mockReturnValue(qb),
    _qb: qb,
  };
}

function makeDb() {
  const repos = new Map<any, ReturnType<typeof createMockRepository>>();
  const getRepo = (entity: any) => {
    if (!repos.has(entity)) {
      repos.set(entity, createMockRepository());
    }
    return repos.get(entity)!;
  };

  const manager = {
    getRepository: vi.fn(getRepo),
  } as unknown as EntityManager;

  const db = {
    manager,
    getRepository: vi.fn(getRepo),
    transaction: vi.fn(async (cb: (m: EntityManager) => Promise<any>) =>
      cb(manager),
    ),
  } as unknown as DataSource;

  return { db, getRepo };
}

describe('ProductsService', () => {
  let service: ProductsService;
  let db: ReturnType<typeof makeDb>['db'];
  let getRepo: ReturnType<typeof makeDb>['getRepo'];
  let mockConfig: { getImagePolicy: ReturnType<typeof vi.fn> };
  let mockOutbox: { enqueue: ReturnType<typeof vi.fn> };
  let mockImageUpload: { remove: ReturnType<typeof vi.fn> };
  let mockInventory: { getSkuSummaries: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    const dbMock = makeDb();
    db = dbMock.db;
    getRepo = dbMock.getRepo;
    mockConfig = {
      getImagePolicy: vi.fn().mockResolvedValue({ ...DEFAULT_IMAGE_POLICY }),
    };
    mockOutbox = { enqueue: vi.fn().mockResolvedValue('event-id-mock') };
    mockImageUpload = { remove: vi.fn().mockResolvedValue(undefined) };
    mockInventory = {
      getSkuSummaries: vi.fn().mockResolvedValue(new Map()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: DataSource, useValue: db },
        { provide: CatalogConfigService, useValue: mockConfig },
        { provide: OutboxService, useValue: mockOutbox },
        { provide: ProductImageUploadService, useValue: mockImageUpload },
        { provide: FulfillmentInventoryClient, useValue: mockInventory },
      ],
    }).compile();
    service = module.get(ProductsService);
  });

  describe('ALLOWED_TRANSITIONS (AC1)', () => {
    it('DRAFT allows ACTIVE and ARCHIVED', () => {
      expect(ALLOWED_TRANSITIONS.DRAFT).toContain('ACTIVE');
      expect(ALLOWED_TRANSITIONS.DRAFT).toContain('ARCHIVED');
    });

    it('ACTIVE allows INACTIVE and ARCHIVED', () => {
      expect(ALLOWED_TRANSITIONS.ACTIVE).toContain('INACTIVE');
      expect(ALLOWED_TRANSITIONS.ACTIVE).toContain('ARCHIVED');
    });

    it('INACTIVE allows ACTIVE and ARCHIVED', () => {
      expect(ALLOWED_TRANSITIONS.INACTIVE).toContain('ACTIVE');
      expect(ALLOWED_TRANSITIONS.INACTIVE).toContain('ARCHIVED');
    });

    it('ARCHIVED has no allowed transitions (terminal)', () => {
      expect(ALLOWED_TRANSITIONS.ARCHIVED).toHaveLength(0);
    });

    it('DRAFT does NOT allow INACTIVE', () => {
      expect(ALLOWED_TRANSITIONS.DRAFT).not.toContain('INACTIVE');
    });

    it('any status does NOT allow DRAFT (cannot revert)', () => {
      for (const from of Object.keys(ALLOWED_TRANSITIONS) as ProductStatus[]) {
        expect(ALLOWED_TRANSITIONS[from]).not.toContain('DRAFT');
      }
    });
  });

  describe('transitionStatus() — allow-list enforcement (AC1)', () => {
    it('transitions DRAFT → ACTIVE and writes audit log', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'DRAFT' }),
      );
      getRepo(ProductEntity).findOneOrFail.mockResolvedValueOnce(
        makeProduct({ status: 'ACTIVE' }),
      );
      getRepo(ProductSkuEntity).find.mockResolvedValueOnce([
        { id: 'sku-1', productId: 'prod-1', isActive: true, isDeleted: false },
      ]);
      mockInventory.getSkuSummaries.mockResolvedValueOnce(
        new Map([
          [
            'sku-1',
            {
              total_qty: '1',
              available_qty: '1',
              reserved_qty: '0',
              unavailable_qty: '0',
              inventory_state: 'DANG_CON_HANG',
            },
          ],
        ]),
      );

      await service.transitionStatus(
        'prod-1',
        { newStatus: 'ACTIVE' },
        SELLER_CTX,
      );

      expect(getRepo(ProductEntity).update).toHaveBeenCalledWith('prod-1', {
        status: 'ACTIVE',
        updatedAt: expect.any(Date),
      });
      expect(getRepo(ProductStatusAuditEntity).save).toHaveBeenCalled();
      expect(mockOutbox.enqueue).toHaveBeenCalled();
    });

    it('rejects DRAFT → ACTIVE when active SKU has no inventory', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'DRAFT' }),
      );
      getRepo(ProductSkuEntity).find.mockResolvedValueOnce([
        { id: 'sku-1', productId: 'prod-1', isActive: true, isDeleted: false },
      ]);
      mockInventory.getSkuSummaries.mockResolvedValueOnce(
        new Map([
          [
            'sku-1',
            {
              total_qty: '0',
              available_qty: '0',
              reserved_qty: '0',
              unavailable_qty: '0',
              inventory_state: 'CHUA_NHAP_KHO',
            },
          ],
        ]),
      );

      await expect(
        service.transitionStatus('prod-1', { newStatus: 'ACTIVE' }, SELLER_CTX),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_INVENTORY_NOT_READY' },
      });
    });

    it('throws BadRequestException for invalid transition (DRAFT → INACTIVE)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'DRAFT' }),
      );

      await expect(
        service.transitionStatus(
          'prod-1',
          { newStatus: 'INACTIVE' },
          SELLER_CTX,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws with code INVALID_STATUS_TRANSITION', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'DRAFT' }),
      );

      await expect(
        service.transitionStatus(
          'prod-1',
          { newStatus: 'INACTIVE' },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVALID_STATUS_TRANSITION' },
      });
    });

    it('throws BadRequestException for ARCHIVED → ACTIVE (terminal)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ARCHIVED' }),
      );

      await expect(
        service.transitionStatus('prod-1', { newStatus: 'ACTIVE' }, SELLER_CTX),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException for ACTIVE → DRAFT (cannot revert)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ACTIVE' }),
      );

      await expect(
        service.transitionStatus('prod-1', { newStatus: 'DRAFT' }, SELLER_CTX),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Ownership (AC2)', () => {
    it('seller can update their own product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValue(
        makeProduct({ sellerId: 'user-seller' }),
      );

      await expect(
        service.update('prod-1', { name: 'Updated' }, SELLER_CTX),
      ).resolves.toBeDefined();
    });

    it('seller cannot update another seller product → ForbiddenException', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'other-seller' }),
      );

      await expect(
        service.update('prod-1', { name: 'Hack' }, SELLER_CTX),
      ).rejects.toThrow(ForbiddenException);
    });

    it('forbidden throws with code PRODUCT_ACCESS_DENIED', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'other-seller' }),
      );

      await expect(
        service.update('prod-1', { name: 'X' }, SELLER_CTX),
      ).rejects.toMatchObject({ response: { code: 'PRODUCT_ACCESS_DENIED' } });
    });

    it('admin can update any product regardless of seller_id', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValue(
        makeProduct({ sellerId: 'different-seller' }),
      );

      await expect(
        service.update('prod-1', { name: 'Admin Updated' }, ADMIN_CTX),
      ).resolves.toBeDefined();
    });

    it('admin can delete a product not owned by them', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'someone-else' }),
      );

      await expect(
        service.remove('prod-1', ADMIN_CTX),
      ).resolves.toBeUndefined();
    });

    it('seller cannot delete a product they do not own', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'other-seller' }),
      );

      await expect(service.remove('prod-1', SELLER_CTX)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('sellerId is set from CallerContext, not from any body field (AC2)', async () => {
      await service.create({ name: 'Test Product' }, SELLER_CTX);

      expect(getRepo(ProductEntity).create).toHaveBeenCalledWith(
        expect.objectContaining({ sellerId: 'user-seller' }),
      );
    });
  });

  describe('create() — always starts at DRAFT (AC1)', () => {
    it('status is hardcoded to DRAFT regardless of caller input', async () => {
      await service.create({ name: 'New Product' }, SELLER_CTX);

      expect(getRepo(ProductEntity).create).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'DRAFT' }),
      );
    });
  });

  describe('Currency (AC3)', () => {
    it('CURRENCY constant is VND', () => {
      expect(CURRENCY).toBe('VND');
    });

    it('addSku() response includes currency: VND', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductSkuEntity).save.mockResolvedValueOnce({
        id: 'sku-1',
        skuCode: 'SKU-001',
        price: '15990000',
        isActive: true,
      });

      const result = await service.addSku(
        'prod-1',
        {
          skuCode: 'SKU-001',
          price: 15990000,
        },
        SELLER_CTX,
      );

      expect((result as any).currency).toBe('VND');
    });

    it('addSku() rejects negative price', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());

      await expect(
        service.addSku('prod-1', { skuCode: 'SKU-001', price: -1 }, SELLER_CTX),
      ).rejects.toThrow(BadRequestException);
    });

    it('addSku() rejects negative compareAtPrice', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());

      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'SKU-001', price: 100, compareAtPrice: -1 },
          SELLER_CTX,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Duplicate SKU code (AC3)', () => {
    it('throws ConflictException with SKU_CODE_CONFLICT when sku_code already exists', async () => {
      const pgUniqueViolation = Object.assign(new Error('duplicate key'), {
        code: '23505',
        constraint: 'idx_product_skus_code_active',
      });
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductSkuEntity).save.mockRejectedValueOnce(pgUniqueViolation);

      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DUPE-SKU', price: 100 },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'SKU_CODE_CONFLICT' } });
    });

    it('throws ConflictException (not 500) for duplicate SKU during create()', async () => {
      const pgUniqueViolation = Object.assign(new Error('duplicate key'), {
        code: '23505',
        constraint: 'idx_product_skus_code_active',
      });
      getRepo(ProductSkuEntity).save.mockRejectedValueOnce(pgUniqueViolation);

      await expect(
        service.create(
          { name: 'Prod', skus: [{ skuCode: 'DUPE', price: 100 }] },
          SELLER_CTX,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove() — soft delete (AC5)', () => {
    it('soft-deletes (sets is_deleted=TRUE) instead of hard-delete', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await service.remove('prod-1', SELLER_CTX);

      expect(getRepo(ProductEntity).update).toHaveBeenCalledWith('prod-1', {
        isDeleted: true,
        updatedAt: expect.any(Date),
      });
    });

    it('throws NotFoundException when product does not exist', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(null);
      await expect(service.remove('ghost', SELLER_CTX)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('checkNoActiveOrderReferences (AC4)', () => {
    it('throws ConflictException when product has active order references', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ACTIVE' }),
      );
      getRepo(ProductActiveReferenceEntity).count.mockResolvedValueOnce(2);

      await expect(
        service.transitionStatus(
          'prod-1',
          { newStatus: 'ARCHIVED' },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_HAS_ACTIVE_REFERENCES' },
      });
    });

    it('skips reference check gracefully when table not yet created (42P01)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ACTIVE' }),
      );
      getRepo(ProductActiveReferenceEntity).count.mockRejectedValueOnce({
        code: '42P01',
      });

      await expect(
        service.transitionStatus(
          'prod-1',
          { newStatus: 'ARCHIVED' },
          SELLER_CTX,
        ),
      ).resolves.toBeDefined();
    });
  });

  describe('findOne()', () => {
    it('throws NotFoundException for unknown product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(null);
      await expect(service.findOne('ghost')).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateSku()', () => {
    it('updates SKU fields and returns VND currency', async () => {
      const repo = getRepo(ProductSkuEntity);
      repo.findOne.mockResolvedValueOnce({
        id: 'sku-1',
        productId: 'prod-1',
        isDeleted: false,
        skuCode: 'OLD-SKU',
        attributes: { variant: 'Old' },
        price: '100',
        compareAtPrice: null,
        barcode: null,
        weightGrams: null,
        lengthMm: null,
        widthMm: null,
        heightMm: null,
        isActive: true,
      });
      repo.findOneOrFail.mockResolvedValueOnce({
        id: 'sku-1',
        productId: 'prod-1',
        isDeleted: false,
        skuCode: 'NEW-SKU',
        attributes: { variant: 'New' },
        price: '200',
        compareAtPrice: null,
        barcode: null,
        weightGrams: null,
        lengthMm: null,
        widthMm: null,
        heightMm: null,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.updateSku(
        'prod-1',
        'sku-1',
        { skuCode: 'NEW-SKU', price: 200, attributes: { variant: 'New' } },
        SELLER_CTX,
      );

      expect(repo.update).toHaveBeenCalled();
      expect(result).toMatchObject({
        id: 'sku-1',
        sku_code: 'NEW-SKU',
        price: '200',
        currency: 'VND',
      });
    });

    it('throws NotFoundException for an unknown SKU', async () => {
      getRepo(ProductSkuEntity).findOne.mockResolvedValueOnce(null);
      await expect(
        service.updateSku('prod-1', 'missing', { price: 100 }, SELLER_CTX),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('addSku() — physical dimensions (AC3)', () => {
    it('persists lengthMm/widthMm/heightMm and returns them in the response', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductSkuEntity).save.mockResolvedValueOnce({
        id: 'sku-dim-1',
        skuCode: 'DIM-001',
        price: '1000000',
        lengthMm: '160.00',
        widthMm: '75.00',
        heightMm: '8.00',
        isActive: true,
      });

      const result = await service.addSku(
        'prod-1',
        {
          skuCode: 'DIM-001',
          price: 1000000,
          lengthMm: 160,
          widthMm: 75,
          heightMm: 8,
        },
        SELLER_CTX,
      );

      expect((result as any).length_mm).toBe('160.00');
      expect((result as any).width_mm).toBe('75.00');
      expect((result as any).height_mm).toBe('8.00');
    });

    it('rejects negative lengthMm', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DIM-002', price: 100, lengthMm: -1 },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_LENGTHMM' } });
    });

    it('rejects negative widthMm', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DIM-003', price: 100, widthMm: -1 },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_WIDTHMM' } });
    });

    it('rejects negative heightMm', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DIM-004', price: 100, heightMm: -1 },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_HEIGHTMM' } });
    });

    it('rejects NaN dimensions (class-validator bypass)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DIM-005', price: 100, lengthMm: NaN },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_LENGTHMM' } });
    });

    it('rejects Infinity dimensions', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DIM-006', price: 100, widthMm: Infinity },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_WIDTHMM' } });
    });

    it('allows omitting all dimensions (nullable — digital goods)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductSkuEntity).save.mockResolvedValueOnce({
        id: 'sku-no-dim',
        skuCode: 'NO-DIM',
        price: '100',
        lengthMm: null,
        widthMm: null,
        heightMm: null,
        isActive: true,
      });

      const result = await service.addSku(
        'prod-1',
        { skuCode: 'NO-DIM', price: 100 },
        SELLER_CTX,
      );
      expect((result as any).currency).toBe('VND');
    });
  });

  describe('findOne() — SKU dimensions in response (AC3)', () => {
    it('returns length_mm/width_mm/height_mm per SKU', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductSkuEntity).find.mockResolvedValueOnce([
        {
          id: 'sku-1',
          skuCode: 'DIM-1',
          price: '1000',
          lengthMm: '160.00',
          widthMm: '75.00',
          heightMm: '8.00',
          isActive: true,
        },
      ]);
      getRepo(ProductImageEntity).find.mockResolvedValueOnce([]);

      const result = await service.findOne('prod-1');
      const sku = result.skus[0] as any;
      expect(sku.length_mm).toBe('160.00');
      expect(sku.width_mm).toBe('75.00');
      expect(sku.height_mm).toBe('8.00');
      expect(sku.currency).toBe('VND');
    });
  });

  describe('addSku() — decimal/numeric validation (AC3)', () => {
    it('rejects non-numeric price (string payload from client)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku(
          'prod-1',
          { skuCode: 'DEC-1', price: 'abc' as any },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_PRICE' } });
    });

    it('rejects NaN price', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      await expect(
        service.addSku('prod-1', { skuCode: 'DEC-2', price: NaN }, SELLER_CTX),
      ).rejects.toMatchObject({ response: { code: 'INVALID_PRICE' } });
    });

    it('preserves 2-decimal precision from DB NUMERIC round-trip', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductSkuEntity).save.mockResolvedValueOnce({
        id: 'sku-prec',
        skuCode: 'PREC-1',
        price: '15990000.50',
        compareAtPrice: '19990000.00',
        isActive: true,
      });

      const result = await service.addSku(
        'prod-1',
        {
          skuCode: 'PREC-1',
          price: 15990000.5,
          compareAtPrice: 19990000.0,
        },
        SELLER_CTX,
      );

      expect((result as any).price).toBe('15990000.50');
      expect((result as any).compare_at_price).toBe('19990000.00');
    });
  });

  describe('checkNoActiveOrderReferences (AC4) — real blocking', () => {
    it('blocks remove() when active reference count > 0', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'user-seller' }),
      );
      getRepo(ProductActiveReferenceEntity).count.mockResolvedValueOnce(2);

      await expect(service.remove('prod-1', SELLER_CTX)).rejects.toMatchObject({
        response: { code: 'PRODUCT_HAS_ACTIVE_REFERENCES' },
      });
    });

    it('throws ConflictException (not 500) when references block delete', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'user-seller' }),
      );
      getRepo(ProductActiveReferenceEntity).count.mockResolvedValueOnce(1);

      await expect(service.remove('prod-1', SELLER_CTX)).rejects.toThrow(
        ConflictException,
      );
    });

    it('proceeds with delete when reference count is 0', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'user-seller' }),
      );
      getRepo(ProductActiveReferenceEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.remove('prod-1', SELLER_CTX),
      ).resolves.toBeUndefined();
      expect(getRepo(ProductEntity).update).toHaveBeenCalledWith('prod-1', {
        isDeleted: true,
        updatedAt: expect.any(Date),
      });
    });

    it('blocks transitionStatus(ARCHIVED) when active references exist', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ACTIVE', sellerId: 'user-seller' }),
      );
      getRepo(ProductActiveReferenceEntity).count.mockResolvedValueOnce(3);

      await expect(
        service.transitionStatus(
          'prod-1',
          { newStatus: 'ARCHIVED' },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_HAS_ACTIVE_REFERENCES' },
      });
    });
  });

  describe('addImage() — NEX-CAT-04 image policy', () => {
    it('inserts a managed image with storage metadata', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'user-seller' }),
      );
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
      getRepo(ProductImageEntity).save.mockResolvedValueOnce({
        id: 'img-1',
        url: 'https://cdn.nexus.vn/products/a.jpg',
        altText: null,
        sortOrder: 0,
        isPrimary: false,
        storageKey: 'products/a.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: '1048576',
        checksum: null,
        createdAt: new Date(),
      });

      const result = await service.addImage(
        'prod-1',
        {
          url: 'https://cdn.nexus.vn/products/a.jpg',
          storageKey: 'products/a.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1048576,
        },
        SELLER_CTX,
      );

      expect((result as any).storage_key).toBe('products/a.jpg');
      expect((result as any).mime_type).toBe('image/jpeg');
    });

    it('normalizes MIME type to lowercase before persisting', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
      getRepo(ProductImageEntity).save.mockResolvedValueOnce({
        id: 'img-1',
        mimeType: 'image/jpeg',
      });

      await service.addImage(
        'prod-1',
        {
          url: 'https://cdn.nexus.vn/a.jpg',
          mimeType: 'IMAGE/JPEG',
        },
        SELLER_CTX,
      );

      expect(getRepo(ProductImageEntity).create).toHaveBeenCalledWith(
        expect.objectContaining({ mimeType: 'image/jpeg' }),
      );
    });

    it('clears previous primary before inserting a new primary image', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
      getRepo(ProductImageEntity).save.mockResolvedValueOnce({
        id: 'img-1',
        isPrimary: true,
      });

      await service.addImage(
        'prod-1',
        {
          url: 'https://cdn.nexus.vn/a.jpg',
          isPrimary: true,
        },
        SELLER_CTX,
      );

      expect(getRepo(ProductImageEntity).update).toHaveBeenCalledWith(
        { productId: 'prod-1' },
        { isPrimary: false },
      );
    });

    it('rejects when product already has MAX_PRODUCT_IMAGES images', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(5);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_LIMIT_EXCEEDED' },
      });
    });

    it('throws ConflictException (not 400/500) for limit exceeded', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(5);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('honours a custom maxCount from the policy', async () => {
      mockConfig.getImagePolicy.mockResolvedValueOnce({
        ...DEFAULT_IMAGE_POLICY,
        maxCount: 2,
      });
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(2);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_LIMIT_EXCEEDED' },
      });
    });

    it('rejects URLs from non-allowlisted hosts when external URLs are disabled', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://evil.example.com/img.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_URL_NOT_ALLOWED' },
      });
    });

    it('rejects malformed URLs', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'not-a-url',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_URL_INVALID' },
      });
    });

    it('rejects non-http(s) URLs (e.g. ftp://)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'ftp://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_URL_INVALID' },
      });
    });

    it('accepts non-allowlisted hosts when allowExternalUrl=true', async () => {
      mockConfig.getImagePolicy.mockResolvedValueOnce({
        ...DEFAULT_IMAGE_POLICY,
        allowExternalUrl: true,
      });
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
      getRepo(ProductImageEntity).save.mockResolvedValueOnce({
        id: 'img-1',
        url: 'https://anywhere.com/a.jpg',
      });

      const result = await service.addImage(
        'prod-1',
        {
          url: 'https://anywhere.com/a.jpg',
        },
        SELLER_CTX,
      );

      expect(result.id).toBe('img-1');
    });

    it('requires storageKey for managed hosts when policy demands it', async () => {
      mockConfig.getImagePolicy.mockResolvedValueOnce({
        ...DEFAULT_IMAGE_POLICY,
        requireStorageKeyForManaged: true,
      });
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_STORAGE_KEY_REQUIRED' },
      });
    });

    it('rejects MIME types outside the allow-list', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.svg',
            mimeType: 'image/svg+xml',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_MIME_NOT_ALLOWED' },
      });
    });

    it('accepts JPEG, PNG and WebP', async () => {
      for (const mime of ['image/jpeg', 'image/png', 'image/webp']) {
        mockConfig.getImagePolicy.mockResolvedValueOnce({
          ...DEFAULT_IMAGE_POLICY,
        });
        getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
        getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
        getRepo(ProductImageEntity).save.mockResolvedValueOnce({
          id: 'img-1',
          mimeType: mime,
        });

        const result = await service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
            mimeType: mime,
          },
          SELLER_CTX,
        );
        expect((result as any).mime_type).toBe(mime);
      }
    });

    it('rejects oversized files', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/big.jpg',
            mimeType: 'image/jpeg',
            sizeBytes: 6 * 1024 * 1024,
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_TOO_LARGE' },
      });
    });

    it('rejects negative sizeBytes', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
            sizeBytes: -1,
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_SIZE_INVALID' },
      });
    });

    it('rejects NaN sizeBytes', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
            sizeBytes: NaN,
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_SIZE_INVALID' },
      });
    });

    it('honours a custom maxSizeBytes from the policy', async () => {
      mockConfig.getImagePolicy.mockResolvedValueOnce({
        ...DEFAULT_IMAGE_POLICY,
        maxSizeBytes: 1024,
      });
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
            sizeBytes: 2048,
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_TOO_LARGE' },
      });
    });

    it('rejects sellers who do not own the product (unauthorized)', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'other-seller' }),
      );

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('unauthorized throws with code PRODUCT_ACCESS_DENIED', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'other-seller' }),
      );

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_ACCESS_DENIED' },
      });
    });

    it('admin can add images to any product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'someone-else' }),
      );
      getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
      getRepo(ProductImageEntity).save.mockResolvedValueOnce({ id: 'img-1' });

      const result = await service.addImage(
        'prod-1',
        {
          url: 'https://cdn.nexus.vn/a.jpg',
        },
        ADMIN_CTX,
      );

      expect(result.id).toBe('img-1');
    });

    it('rejects image changes on an ARCHIVED product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ARCHIVED', sellerId: 'user-seller' }),
      );

      await expect(
        service.addImage(
          'prod-1',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_ARCHIVED' },
      });
    });

    it('allows image additions on DRAFT/ACTIVE/INACTIVE products', async () => {
      for (const status of ['DRAFT', 'ACTIVE', 'INACTIVE']) {
        mockConfig.getImagePolicy.mockResolvedValueOnce({
          ...DEFAULT_IMAGE_POLICY,
        });
        getRepo(ProductEntity).findOne.mockResolvedValueOnce(
          makeProduct({ status, sellerId: 'user-seller' }),
        );
        getRepo(ProductImageEntity).count.mockResolvedValueOnce(0);
        getRepo(ProductImageEntity).save.mockResolvedValueOnce({ id: 'img-1' });

        await expect(
          service.addImage(
            'prod-1',
            {
              url: 'https://cdn.nexus.vn/a.jpg',
            },
            SELLER_CTX,
          ),
        ).resolves.toBeDefined();
      }
    });

    it('throws NotFoundException when product does not exist', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(null);

      await expect(
        service.addImage(
          'ghost',
          {
            url: 'https://cdn.nexus.vn/a.jpg',
          },
          SELLER_CTX,
        ),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_NOT_FOUND' },
      });
    });
  });

  describe('removeImage() — NEX-CAT-04 not found', () => {
    it('removes an image that belongs to the product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).findOne.mockResolvedValueOnce({
        id: 'img-1',
        productId: 'prod-1',
        storageKey: 'products/prod-1/image.jpg',
      });
      getRepo(ProductImageEntity).delete.mockResolvedValueOnce({ affected: 1 });

      await expect(
        service.removeImage('prod-1', 'img-1', SELLER_CTX),
      ).resolves.toBeUndefined();
      expect(mockImageUpload.remove).toHaveBeenCalledWith(
        'products/prod-1/image.jpg',
      );
    });

    it('throws NotFoundException when deleting an unknown image', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).findOne.mockResolvedValueOnce(null);

      await expect(
        service.removeImage('prod-1', 'ghost-img', SELLER_CTX),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_NOT_FOUND' },
      });
    });

    it('throws NotFoundException when image belongs to another product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(makeProduct());
      getRepo(ProductImageEntity).findOne.mockResolvedValueOnce(null);

      await expect(
        service.removeImage('prod-1', 'img-of-other', SELLER_CTX),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_IMAGE_NOT_FOUND' },
      });
    });

    it('rejects unauthorized seller from deleting an image', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ sellerId: 'other-seller' }),
      );

      await expect(
        service.removeImage('prod-1', 'img-1', SELLER_CTX),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects removal on an ARCHIVED product', async () => {
      getRepo(ProductEntity).findOne.mockResolvedValueOnce(
        makeProduct({ status: 'ARCHIVED' }),
      );

      await expect(
        service.removeImage('prod-1', 'img-1', SELLER_CTX),
      ).rejects.toMatchObject({
        response: { code: 'PRODUCT_ARCHIVED' },
      });
    });
  });
});
