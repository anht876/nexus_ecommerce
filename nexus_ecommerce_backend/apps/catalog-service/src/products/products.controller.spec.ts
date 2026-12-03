import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ExecutionContext,
} from '@nestjs/common';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { ProductImageUploadService } from './product-image-upload.service.js';
import { CatalogConfigService } from '../common/catalog-config.service.js';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';

// ─── Guard stubs (controller unit tests skip real auth) ────────────────────
const alwaysAllow = { canActivate: (_ctx: ExecutionContext) => true };

// ─── Mock request (JWT already verified by guard stub) ─────────────────────
function makeReq(userId = 'user-seller', isAdmin = false) {
  return {
    user: {
      id: userId,
      email: 'test@test.com',
      fullName: 'Test User',
      roles: isAdmin ? ['ADMIN'] : ['SELLER'],
      permissions: isAdmin
        ? [
            'PRODUCT.ADMIN',
            'PRODUCT.CREATE',
            'PRODUCT.UPDATE',
            'PRODUCT.DELETE',
          ]
        : ['PRODUCT.CREATE', 'PRODUCT.UPDATE', 'PRODUCT.DELETE'],
      sessionId: 'sid-1',
    },
  };
}

// ─── Mock service ──────────────────────────────────────────────────────────
function makeMockService() {
  return {
    list: vi.fn().mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    }),
    findOne: vi.fn().mockResolvedValue({
      id: 'p1',
      name: 'iPhone 15',
      status: 'ACTIVE',
      skus: [],
      images: [],
    }),
    create: vi.fn().mockResolvedValue({
      id: 'p-new',
      name: 'New Phone',
      slug: 'new-phone',
      status: 'DRAFT',
      skus: [],
      images: [],
    }),
    update: vi
      .fn()
      .mockResolvedValue({ id: 'p1', name: 'Updated', status: 'ACTIVE' }),
    transitionStatus: vi.fn().mockResolvedValue({ id: 'p1', status: 'ACTIVE' }),
    remove: vi.fn().mockResolvedValue(undefined),
    addImage: vi
      .fn()
      .mockResolvedValue({ id: 'img1', url: 'https://cdn.test/img.jpg' }),
    removeImage: vi.fn().mockResolvedValue(undefined),
    addSku: vi.fn().mockResolvedValue({
      id: 'sku-1',
      sku_code: 'SKU-001',
      price: 9990000,
      currency: 'VND',
    }),
    updateSku: vi.fn().mockResolvedValue({
      id: 'sku-1',
      sku_code: 'SKU-001',
      price: 9990000,
      currency: 'VND',
    }),
    removeSku: vi.fn().mockResolvedValue(undefined),
  };
}

// ─── ProductsController ────────────────────────────────────────────────────

describe('ProductsController', () => {
  let controller: ProductsController;
  let svc: ReturnType<typeof makeMockService>;

  beforeEach(async () => {
    svc = makeMockService();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [
        { provide: ProductsService, useValue: svc },
        { provide: ProductImageUploadService, useValue: {} },
        { provide: CatalogConfigService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(alwaysAllow)
      .overrideGuard(PrivilegeGuard)
      .useValue(alwaysAllow)
      .compile();

    controller = module.get(ProductsController);
  });

  // ── list ───────────────────────────────────────────────────────────────

  describe('list()', () => {
    it('returns paginated products with default page=1, limit=20', async () => {
      svc.list.mockResolvedValueOnce({
        items: [
          { id: 'p1', name: 'iPhone 15', status: 'ACTIVE' },
          { id: 'p2', name: 'Galaxy S24', status: 'ACTIVE' },
        ],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      });

      const result = await controller.list({});

      expect(result.items).toHaveLength(2);
      expect(result.pagination.total).toBe(2);
      expect(result.pagination.page).toBe(1);
      expect(result.pagination.limit).toBe(20);
    });

    it('passes status filter to service', async () => {
      await controller.list({ status: 'ACTIVE' as any });
      expect(svc.list).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'ACTIVE' }),
      );
    });

    it('passes search, categoryId, brand and pagination to service', async () => {
      await controller.list({
        search: 'phone',
        categoryId: 'cat-1',
        brand: 'Apple',
        minPrice: 100,
        maxPrice: 500,
        page: 2,
        limit: 10,
      });
      expect(svc.list).toHaveBeenCalledWith({
        search: 'phone',
        categoryId: 'cat-1',
        brand: 'Apple',
        minPrice: 100,
        maxPrice: 500,
        page: 2,
        limit: 10,
        status: undefined,
      });
    });
  });

  // ── findOne ────────────────────────────────────────────────────────────

  describe('findOne()', () => {
    it('returns product with skus and images when found', async () => {
      svc.findOne.mockResolvedValueOnce({
        id: 'p1',
        name: 'iPhone 15',
        status: 'ACTIVE',
        skus: [{ id: 's1', sku_code: 'IP15-BLK', currency: 'VND' }],
        images: [{ id: 'i1', url: 'https://cdn.test/img.jpg' }],
      });

      const result = await controller.findOne('p1');

      expect(result.id).toBe('p1');
      expect(result.skus).toHaveLength(1);
      expect(result.images).toHaveLength(1);
    });

    it('propagates NotFoundException from service', async () => {
      svc.findOne.mockRejectedValueOnce(
        new NotFoundException({ code: 'PRODUCT_NOT_FOUND' }),
      );
      await expect(controller.findOne('ghost')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('skus in response include currency: VND (AC3)', async () => {
      svc.findOne.mockResolvedValueOnce({
        id: 'p1',
        name: 'X',
        status: 'ACTIVE',
        skus: [{ id: 's1', price: 100, currency: 'VND' }],
        images: [],
      });
      const result = await controller.findOne('p1');
      expect(result.skus[0].currency).toBe('VND');
    });
  });

  // ── create ─────────────────────────────────────────────────────────────

  describe('create()', () => {
    it('delegates to service.create with CallerContext from JWT', async () => {
      const req = makeReq('user-seller');
      await controller.create({ name: 'New Phone' }, req as any);
      expect(svc.create).toHaveBeenCalledWith(
        { name: 'New Phone' },
        { userId: 'user-seller', isAdmin: false },
      );
    });

    it('admin context sets isAdmin=true when PRODUCT.ADMIN permission present', async () => {
      const req = makeReq('user-admin', true);
      await controller.create({ name: 'Admin Product' }, req as any);
      expect(svc.create).toHaveBeenCalledWith(expect.any(Object), {
        userId: 'user-admin',
        isAdmin: true,
      });
    });

    it('propagates ConflictException (slug conflict) from service', async () => {
      svc.create.mockRejectedValueOnce(
        new ConflictException({ code: 'PRODUCT_SLUG_CONFLICT' }),
      );
      await expect(
        controller.create({ name: 'X' }, makeReq() as any),
      ).rejects.toThrow(ConflictException);
    });

    it('propagates ConflictException (SKU code conflict) from service', async () => {
      svc.create.mockRejectedValueOnce(
        new ConflictException({ code: 'SKU_CODE_CONFLICT' }),
      );
      await expect(
        controller.create(
          { name: 'X', skus: [{ skuCode: 'DUPE', price: 100 }] },
          makeReq() as any,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  // ── update ─────────────────────────────────────────────────────────────

  describe('update()', () => {
    it('delegates to service.update with id, dto, and CallerContext', async () => {
      const req = makeReq('user-seller');
      await controller.update('p1', { name: 'Updated' }, req as any);
      expect(svc.update).toHaveBeenCalledWith(
        'p1',
        { name: 'Updated' },
        { userId: 'user-seller', isAdmin: false },
      );
    });

    it('propagates ForbiddenException when seller tries to update someone else product', async () => {
      svc.update.mockRejectedValueOnce(
        new ForbiddenException({ code: 'PRODUCT_ACCESS_DENIED' }),
      );
      await expect(
        controller.update('p1', { name: 'Hack' }, makeReq() as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('propagates NotFoundException when product not found', async () => {
      svc.update.mockRejectedValueOnce(
        new NotFoundException({ code: 'PRODUCT_NOT_FOUND' }),
      );
      await expect(
        controller.update('missing', { name: 'X' }, makeReq() as any),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── transitionStatus ──────────────────────────────────────────────────

  describe('transitionStatus()', () => {
    it('delegates to service.transitionStatus with newStatus and reason', async () => {
      const req = makeReq();
      await controller.transitionStatus(
        'p1',
        { newStatus: 'ACTIVE' as any, reason: 'Ready' },
        req as any,
      );
      expect(svc.transitionStatus).toHaveBeenCalledWith(
        'p1',
        { newStatus: 'ACTIVE', reason: 'Ready' },
        { userId: 'user-seller', isAdmin: false },
      );
    });

    it('propagates BadRequestException for invalid transition', async () => {
      svc.transitionStatus.mockRejectedValueOnce(
        new BadRequestException({ code: 'INVALID_STATUS_TRANSITION' }),
      );
      await expect(
        controller.transitionStatus(
          'p1',
          { newStatus: 'INACTIVE' as any },
          makeReq() as any,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── remove ─────────────────────────────────────────────────────────────

  describe('remove()', () => {
    it('delegates to service.remove with CallerContext', async () => {
      const req = makeReq('user-seller');
      await controller.remove('p1', req as any);
      expect(svc.remove).toHaveBeenCalledWith('p1', {
        userId: 'user-seller',
        isAdmin: false,
      });
    });

    it('propagates ForbiddenException when seller tries to delete another seller product', async () => {
      svc.remove.mockRejectedValueOnce(
        new ForbiddenException({ code: 'PRODUCT_ACCESS_DENIED' }),
      );
      await expect(controller.remove('p1', makeReq() as any)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('propagates ConflictException when product has active references (AC4)', async () => {
      svc.remove.mockRejectedValueOnce(
        new ConflictException({ code: 'PRODUCT_HAS_ACTIVE_REFERENCES' }),
      );
      await expect(controller.remove('p1', makeReq() as any)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // NEX-CAT-04: image controller wiring
  // ═══════════════════════════════════════════════════════════════════════

  describe('addImage() — NEX-CAT-04', () => {
    it('delegates to service.addImage with productId, dto, and CallerContext', async () => {
      const req = makeReq();
      await controller.addImage(
        'p1',
        { url: 'https://cdn.test/img.jpg', isPrimary: true },
        req as any,
      );
      expect(svc.addImage).toHaveBeenCalledWith(
        'p1',
        { url: 'https://cdn.test/img.jpg', isPrimary: true },
        { userId: 'user-seller', isAdmin: false },
      );
    });

    it('forwards NEX-CAT-04 metadata fields to the service', async () => {
      const req = makeReq();
      const dto = {
        url: 'https://cdn.nexus.vn/products/a.jpg',
        storageKey: 'products/a.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1048576,
        checksum: 'a'.repeat(64),
        isPrimary: false,
        altText: 'Front view',
        sortOrder: 1,
      };
      await controller.addImage('p1', dto, req as any);
      expect(svc.addImage).toHaveBeenCalledWith('p1', dto, expect.any(Object));
    });

    it('propagates ConflictException when image limit exceeded', async () => {
      svc.addImage.mockRejectedValueOnce(
        new ConflictException({ code: 'PRODUCT_IMAGE_LIMIT_EXCEEDED' }),
      );
      await expect(
        controller.addImage(
          'p1',
          { url: 'https://cdn.test/img.jpg' },
          makeReq() as any,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('propagates BadRequestException when URL host is not allowed', async () => {
      svc.addImage.mockRejectedValueOnce(
        new BadRequestException({ code: 'PRODUCT_IMAGE_URL_NOT_ALLOWED' }),
      );
      await expect(
        controller.addImage(
          'p1',
          { url: 'https://evil.example.com/x.jpg' },
          makeReq() as any,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('propagates BadRequestException when MIME is not allowed', async () => {
      svc.addImage.mockRejectedValueOnce(
        new BadRequestException({ code: 'PRODUCT_IMAGE_MIME_NOT_ALLOWED' }),
      );
      await expect(
        controller.addImage(
          'p1',
          { url: 'https://cdn.test/a.svg', mimeType: 'image/svg+xml' },
          makeReq() as any,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('propagates BadRequestException when size exceeds the limit', async () => {
      svc.addImage.mockRejectedValueOnce(
        new BadRequestException({ code: 'PRODUCT_IMAGE_TOO_LARGE' }),
      );
      await expect(
        controller.addImage(
          'p1',
          { url: 'https://cdn.test/a.jpg', sizeBytes: 6 * 1024 * 1024 },
          makeReq() as any,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('propagates ForbiddenException when seller does not own the product', async () => {
      svc.addImage.mockRejectedValueOnce(
        new ForbiddenException({ code: 'PRODUCT_ACCESS_DENIED' }),
      );
      await expect(
        controller.addImage(
          'p1',
          { url: 'https://cdn.test/img.jpg' },
          makeReq() as any,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('propagates NotFoundException when product not found', async () => {
      svc.addImage.mockRejectedValueOnce(
        new NotFoundException({ code: 'PRODUCT_NOT_FOUND' }),
      );
      await expect(
        controller.addImage(
          'missing',
          { url: 'https://cdn.test/img.jpg' },
          makeReq() as any,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('removeImage() — NEX-CAT-04', () => {
    it('delegates to service.removeImage with productId, imageId and CallerContext', async () => {
      const req = makeReq('user-seller');
      await controller.removeImage('p1', 'img-1', req as any);
      expect(svc.removeImage).toHaveBeenCalledWith('p1', 'img-1', {
        userId: 'user-seller',
        isAdmin: false,
      });
    });

    it('propagates NotFoundException when image does not exist (NEX-CAT-04 AC)', async () => {
      svc.removeImage.mockRejectedValueOnce(
        new NotFoundException({ code: 'PRODUCT_IMAGE_NOT_FOUND' }),
      );
      await expect(
        controller.removeImage('p1', 'ghost-img', makeReq() as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('propagates ConflictException when product is archived', async () => {
      svc.removeImage.mockRejectedValueOnce(
        new ConflictException({ code: 'PRODUCT_ARCHIVED' }),
      );
      await expect(
        controller.removeImage('p1', 'img-1', makeReq() as any),
      ).rejects.toThrow(ConflictException);
    });
  });

  // ── SKUs ───────────────────────────────────────────────────────────────

  describe('updateSku()', () => {
    it('delegates to service and returns updated SKU', async () => {
      const result = await controller.updateSku(
        'p1',
        'sku-1',
        { skuCode: 'SKU-002', price: 1000 },
        makeReq() as any,
      );

      expect(svc.updateSku).toHaveBeenCalledWith(
        'p1',
        'sku-1',
        { skuCode: 'SKU-002', price: 1000 },
        { userId: 'user-seller', isAdmin: false },
      );
      expect((result as any).currency).toBe('VND');
    });

    it('propagates NotFoundException for missing SKU', async () => {
      svc.updateSku.mockRejectedValueOnce(
        new NotFoundException({ code: 'SKU_NOT_FOUND' }),
      );
      await expect(
        controller.updateSku(
          'p1',
          'missing-sku',
          { price: 1000 },
          makeReq() as any,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('addSku()', () => {
    it('response includes currency: VND (AC3)', async () => {
      const result = await controller.addSku(
        'p1',
        { skuCode: 'SKU-001', price: 9990000 },
        makeReq() as any,
      );
      expect((result as any).currency).toBe('VND');
    });

    it('propagates ConflictException for duplicate SKU code', async () => {
      svc.addSku.mockRejectedValueOnce(
        new ConflictException({ code: 'SKU_CODE_CONFLICT' }),
      );
      await expect(
        controller.addSku(
          'p1',
          { skuCode: 'DUPE', price: 100 },
          makeReq() as any,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });
});
