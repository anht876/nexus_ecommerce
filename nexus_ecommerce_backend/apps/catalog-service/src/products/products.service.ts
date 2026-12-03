import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { randomUUID } from 'node:crypto';
import { slugify } from '../common/slug.util.js';
import { CatalogConfigService } from '../common/catalog-config.service.js';
import { ProductEntity } from '../database/entities/product.entity.js';
import { ProductSkuEntity } from '../database/entities/product-sku.entity.js';
import { ProductImageEntity } from '../database/entities/product-image.entity.js';
import { ProductStatusAuditEntity } from '../database/entities/product-status-audit.entity.js';
import { ProductActiveReferenceEntity } from '../database/entities/product-active-reference.entity.js';
import { OutboxService } from '../messaging/outbox.service.js';
import { ProductImageUploadService } from './product-image-upload.service.js';
import {
  FulfillmentInventoryClient,
  type InventoryState,
  type SkuInventorySummary,
} from './fulfillment-inventory.client.js';

export const CURRENCY = 'VND';

export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

export const ALLOWED_TRANSITIONS: Readonly<
  Record<ProductStatus, readonly ProductStatus[]>
> = {
  DRAFT: ['ACTIVE', 'ARCHIVED'],
  ACTIVE: ['INACTIVE', 'ARCHIVED'],
  INACTIVE: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: [],
} as const;

export interface CreateSkuInput {
  skuCode: string;
  attributes?: Record<string, unknown>;
  price: number;
  compareAtPrice?: number;
  barcode?: string;
  weightGrams?: number;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
}

export type UpdateSkuInput = Partial<CreateSkuInput>;

export interface CreateProductInput {
  name: string;
  slug?: string;
  description?: string;
  descriptionHtml?: string;
  categoryId?: string;
  brand?: string;
  skus?: CreateSkuInput[];
}

export interface UpdateProductInput {
  name?: string;
  slug?: string;
  description?: string;
  descriptionHtml?: string;
  categoryId?: string | null;
  brand?: string;
}

export interface TransitionStatusInput {
  newStatus: string;
  reason?: string;
}

export interface ListProductsInput {
  search?: string;
  categoryId?: string;
  brand?: string;
  status?: string;
  sellerId?: string;
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  limit?: number;
}

export interface AddImageInput {
  url: string;
  altText?: string;
  sortOrder?: number;
  isPrimary?: boolean;
  storageKey?: string;
  mimeType?: string;
  sizeBytes?: number;
  checksum?: string;
}

export interface CallerContext {
  userId: string;
  isAdmin: boolean;
}

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private readonly db: DataSource,
    private readonly config: CatalogConfigService,
    private readonly outbox: OutboxService,
    private readonly imageUpload: ProductImageUploadService,
    private readonly inventory: FulfillmentInventoryClient,
  ) {}

  private isNonNegativeFinite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  private async loadProductWithOwnership(
    id: string,
    caller: CallerContext,
    manager: EntityManager = this.db.manager,
  ): Promise<{ id: string; status: string; seller_id: string | null }> {
    const product = await manager.getRepository(ProductEntity).findOne({
      where: { id, isDeleted: false },
      select: { id: true, status: true, sellerId: true },
    });
    if (!product) {
      throw new NotFoundException({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });
    }
    if (!caller.isAdmin && product.sellerId !== caller.userId) {
      throw new ForbiddenException({
        code: 'PRODUCT_ACCESS_DENIED',
        message: 'You do not have permission to modify this product.',
      });
    }
    return {
      id: product.id,
      status: product.status,
      seller_id: product.sellerId,
    };
  }

  private validateDimensions(input: {
    lengthMm?: unknown;
    widthMm?: unknown;
    heightMm?: unknown;
  }): void {
    const fields = ['lengthMm', 'widthMm', 'heightMm'] as const;
    for (const field of fields) {
      const value = input[field];
      if (value === undefined) continue;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new BadRequestException({
          code: `INVALID_${field.toUpperCase()}`,
          message: `${field} must be a non-negative number.`,
        });
      }
    }
  }

  private handleUniqueViolation(err: unknown, slug: string): never {
    const e = err as { code?: string; constraint?: string; message?: string };
    if (e.code === '23505' || e.message?.includes('duplicate key')) {
      if (e.constraint?.includes('slug') || e.message?.includes('slug')) {
        throw new ConflictException({
          code: 'PRODUCT_SLUG_CONFLICT',
          message: `Slug "${slug}" is already in use by another product.`,
        });
      }
      if (e.constraint?.includes('sku') || e.message?.includes('sku')) {
        throw new ConflictException({
          code: 'SKU_CODE_CONFLICT',
          message: 'One or more SKU codes are already in use.',
        });
      }
      throw new ConflictException({
        code: 'PRODUCT_UNIQUE_CONFLICT',
        message: 'Product data violates a uniqueness constraint.',
      });
    }
    throw err;
  }

  private async getInventorySummaries(
    skus: ProductSkuEntity[],
  ): Promise<Map<string, SkuInventorySummary>> {
    return this.inventory.getSkuSummaries(skus.map((sku) => sku.id));
  }

  private inventoryFields(summary: SkuInventorySummary | undefined): {
    total_qty: string | null;
    available_qty: string | null;
    reserved_qty: string | null;
    unavailable_qty: string | null;
    inventory_state: InventoryState;
  } {
    return (
      summary ?? {
        total_qty: null,
        available_qty: null,
        reserved_qty: null,
        unavailable_qty: null,
        inventory_state: 'KHONG_XAC_DINH',
      }
    );
  }

  private productInventoryState(
    summaries: Map<string, SkuInventorySummary>,
    skus: ProductSkuEntity[],
  ): InventoryState {
    const activeSkus = skus.filter((sku) => sku.isActive);
    if (activeSkus.length === 0) return 'CHUA_NHAP_KHO';
    const states = activeSkus.map((sku) => summaries.get(sku.id));
    if (
      states.some((summary) => summary?.inventory_state === 'DANG_CON_HANG')
    ) {
      return 'DANG_CON_HANG';
    }
    if (states.some((summary) => summary?.inventory_state === 'HET_HANG')) {
      return 'HET_HANG';
    }
    return 'CHUA_NHAP_KHO';
  }

  private extractUrlHost(input: string): string | null {
    try {
      const parsed = new URL(input.trim());
      if (!['http:', 'https:'].includes(parsed.protocol)) return null;
      return parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  async list(opts: ListProductsInput) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const offset = (page - 1) * limit;

    const qb = this.db
      .getRepository(ProductEntity)
      .createQueryBuilder('p')
      .where('p.isDeleted = FALSE');

    if (opts.search?.trim()) {
      qb.andWhere('(p.name ILIKE :search OR p.brand ILIKE :search)', {
        search: `%${opts.search.trim()}%`,
      });
    }
    if (opts.categoryId) {
      qb.andWhere('p.categoryId = :categoryId', {
        categoryId: opts.categoryId,
      });
    }
    if (opts.brand) {
      qb.andWhere('p.brand ILIKE :brand', { brand: `%${opts.brand}%` });
    }
    if (opts.status) {
      qb.andWhere('p.status = :status', { status: opts.status });
    }
    if (opts.sellerId) {
      qb.andWhere('p.sellerId = :sellerId', { sellerId: opts.sellerId });
    }
    if (
      opts.minPrice !== undefined &&
      opts.maxPrice !== undefined &&
      opts.minPrice > opts.maxPrice
    ) {
      throw new BadRequestException({
        code: 'INVALID_PRICE_RANGE',
        message: 'minPrice cannot be greater than maxPrice.',
      });
    }
    if (
      opts.minPrice !== undefined &&
      opts.maxPrice !== undefined &&
      opts.minPrice > opts.maxPrice
    ) {
      throw new BadRequestException({
        code: 'INVALID_PRICE_RANGE',
        message: 'minPrice cannot be greater than maxPrice.',
      });
    }

    if (opts.minPrice !== undefined || opts.maxPrice !== undefined) {
      qb.innerJoin(
        ProductSkuEntity,
        'priceSku',
        'priceSku.productId = p.id AND priceSku.isDeleted = FALSE AND priceSku.isActive = TRUE',
      );
      if (opts.minPrice !== undefined) {
        qb.andWhere('priceSku.price >= :minPrice', { minPrice: opts.minPrice });
      }
      if (opts.maxPrice !== undefined) {
        qb.andWhere('priceSku.price <= :maxPrice', { maxPrice: opts.maxPrice });
      }
      // Tránh nhân bản product khi 1 product có nhiều SKU khớp khoảng giá
      qb.distinct(true);
    }

    const [items, total] = await qb
      .orderBy('p.createdAt', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();

    const images = items.length
      ? await this.db.getRepository(ProductImageEntity).find({
          where: { productId: In(items.map((item) => item.id)) },
          order: { sortOrder: 'ASC' },
        })
      : [];
    const skus = items.length
      ? await this.db.getRepository(ProductSkuEntity).find({
          where: {
            productId: In(items.map((item) => item.id)),
            isDeleted: false,
          },
          order: { createdAt: 'ASC' },
        })
      : [];
    const inventory = skus.length
      ? await this.getInventorySummaries(skus)
      : new Map<string, SkuInventorySummary>();
    const skusByProduct = new Map<string, ProductSkuEntity[]>();
    for (const sku of skus) {
      const productSkus = skusByProduct.get(sku.productId) ?? [];
      productSkus.push(sku);
      skusByProduct.set(sku.productId, productSkus);
    }
    const imagesByProduct = new Map<string, ProductImageEntity[]>();

    for (const image of images) {
      const productImages = imagesByProduct.get(image.productId) ?? [];
      productImages.push(image);
      imagesByProduct.set(image.productId, productImages);
    }

    const mapped = items.map((p) => {
      const productSkus = skusByProduct.get(p.id) ?? [];
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        brand: p.brand,
        status: p.status,
        category_id: p.categoryId,
        seller_id: p.sellerId,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
        images: (imagesByProduct.get(p.id) ?? []).map((image) => ({
          id: image.id,
          url: image.url,
          alt_text: image.altText,
          sort_order: image.sortOrder,
          is_primary: image.isPrimary,
          storage_key: image.storageKey,
          mime_type: image.mimeType,
          size_bytes: image.sizeBytes,
          checksum: image.checksum,
          created_at: image.createdAt,
        })),
        inventory_state: this.productInventoryState(inventory, productSkus),
        skus: productSkus.map((sku) => ({
          id: sku.id,
          sku_code: sku.skuCode,
          attributes: sku.attributes,
          price: sku.price,
          compare_at_price: sku.compareAtPrice,
          barcode: sku.barcode,
          is_active: sku.isActive,
          currency: CURRENCY,
          ...this.inventoryFields(inventory.get(sku.id)),
        })),
      };
    });

    return {
      items: mapped,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string) {
    const product = await this.db.getRepository(ProductEntity).findOne({
      where: { id, isDeleted: false },
    });
    if (!product)
      throw new NotFoundException({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });

    const skus = await this.db.getRepository(ProductSkuEntity).find({
      where: { productId: id, isDeleted: false },
      order: { createdAt: 'ASC' },
    });

    const images = await this.db.getRepository(ProductImageEntity).find({
      where: { productId: id },
      order: { sortOrder: 'ASC' },
    });

    const inventory = skus.length
      ? await this.getInventorySummaries(skus)
      : new Map<string, SkuInventorySummary>();
    const enrichedSkus = skus.map((s) => ({
      id: s.id,
      sku_code: s.skuCode,
      attributes: s.attributes,
      price: s.price,
      compare_at_price: s.compareAtPrice,
      barcode: s.barcode,
      weight_grams: s.weightGrams,
      length_mm: s.lengthMm,
      width_mm: s.widthMm,
      height_mm: s.heightMm,
      is_active: s.isActive,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      currency: CURRENCY,
      ...this.inventoryFields(inventory.get(s.id)),
    }));

    const mappedImages = images.map((img) => ({
      id: img.id,
      url: img.url,
      alt_text: img.altText,
      sort_order: img.sortOrder,
      is_primary: img.isPrimary,
      storage_key: img.storageKey,
      mime_type: img.mimeType,
      size_bytes: img.sizeBytes,
      checksum: img.checksum,
      created_at: img.createdAt,
    }));

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      description_html: product.descriptionHtml,
      brand: product.brand,
      status: product.status,
      category_id: product.categoryId,
      seller_id: product.sellerId,
      created_at: product.createdAt,
      updated_at: product.updatedAt,
      inventory_state: this.productInventoryState(inventory, skus),
      skus: enrichedSkus,
      images: mappedImages,
    };
  }

  async create(input: CreateProductInput, caller: CallerContext) {
    const id = randomUUID();
    const slug = input.slug ?? slugify(input.name);
    if (!slug) {
      throw new BadRequestException({
        code: 'INVALID_SLUG',
        message: 'Could not generate a valid slug from the product name.',
      });
    }

    try {
      return await this.db.transaction(async (manager) => {
        const prodRepo = manager.getRepository(ProductEntity);
        const product = await prodRepo.save(
          prodRepo.create({
            id,
            name: input.name,
            slug,
            description: input.description ?? null,
            descriptionHtml: input.descriptionHtml ?? null,
            categoryId: input.categoryId ?? null,
            brand: input.brand ?? null,
            status: 'DRAFT',
            sellerId: caller.userId,
          }),
        );

        const skuRepo = manager.getRepository(ProductSkuEntity);
        const skus: unknown[] = [];
        for (const skuInput of input.skus ?? []) {
          const originalLabel = `SKU "${skuInput.skuCode}"`;
          if (!this.isNonNegativeFinite(skuInput.price)) {
            throw new BadRequestException({
              code: 'INVALID_PRICE',
              message: `${originalLabel}: price must be a finite non-negative number.`,
            });
          }
          if (
            skuInput.compareAtPrice !== undefined &&
            !this.isNonNegativeFinite(skuInput.compareAtPrice)
          ) {
            throw new BadRequestException({
              code: 'INVALID_COMPARE_AT_PRICE',
              message: `${originalLabel}: compareAtPrice must be a finite non-negative number.`,
            });
          }
          this.validateDimensions(skuInput);

          const skuCode = skuInput.skuCode.trim();
          if (!skuCode) {
            throw new BadRequestException({
              code: 'INVALID_SKU_CODE',
              message: `${originalLabel}: skuCode must not be empty after trimming.`,
            });
          }

          const sku = await skuRepo.save(
            skuRepo.create({
              id: randomUUID(),
              productId: id,
              skuCode,
              attributes: skuInput.attributes ?? {},
              price: String(skuInput.price),
              compareAtPrice:
                skuInput.compareAtPrice !== undefined
                  ? String(skuInput.compareAtPrice)
                  : null,
              barcode: skuInput.barcode ?? null,
              weightGrams:
                skuInput.weightGrams !== undefined
                  ? String(skuInput.weightGrams)
                  : null,
              lengthMm:
                skuInput.lengthMm !== undefined
                  ? String(skuInput.lengthMm)
                  : null,
              widthMm:
                skuInput.widthMm !== undefined
                  ? String(skuInput.widthMm)
                  : null,
              heightMm:
                skuInput.heightMm !== undefined
                  ? String(skuInput.heightMm)
                  : null,
              isActive: true,
            }),
          );

          skus.push({
            id: sku.id,
            sku_code: sku.skuCode,
            attributes: sku.attributes,
            price: sku.price,
            compare_at_price: sku.compareAtPrice,
            barcode: sku.barcode,
            weight_grams: sku.weightGrams,
            length_mm: sku.lengthMm,
            width_mm: sku.widthMm,
            height_mm: sku.heightMm,
            is_active: sku.isActive,
            currency: CURRENCY,
          });
        }

        await this.outbox.enqueue(manager, {
          eventType: 'ProductCreated',
          eventVersion: 1,
          aggregateType: 'Product',
          aggregateId: product.id,
          payload: {
            productId: product.id,
            sellerId: product.sellerId,
            categoryId: product.categoryId,
            brand: product.brand,
            name: product.name,
            slug: product.slug,
            status: product.status,
            occurredAt: new Date().toISOString(),
          },
        });

        return {
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          brand: product.brand,
          status: product.status,
          category_id: product.categoryId,
          seller_id: product.sellerId,
          created_at: product.createdAt,
          updated_at: product.updatedAt,
          skus,
          images: [],
        };
      });
    } catch (err) {
      this.handleUniqueViolation(err, slug);
    }
  }

  async update(id: string, input: UpdateProductInput, caller: CallerContext) {
    await this.loadProductWithOwnership(id, caller);

    if (input.slug !== undefined && !input.slug) {
      throw new BadRequestException({
        code: 'INVALID_SLUG',
        message: 'Slug cannot be empty.',
      });
    }

    const changedFields: string[] = [];
    const patch: QueryDeepPartialEntity<ProductEntity> = {
      updatedAt: new Date(),
    };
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
    if (input.descriptionHtml !== undefined) {
      patch.descriptionHtml = input.descriptionHtml;
      changedFields.push('descriptionHtml');
    }
    if ('categoryId' in input) {
      patch.categoryId = input.categoryId ?? null;
      changedFields.push('categoryId');
    }
    if (input.brand !== undefined) {
      patch.brand = input.brand;
      changedFields.push('brand');
    }

    try {
      await this.db.transaction(async (manager) => {
        await manager
          .getRepository(ProductEntity)
          .update(id, patch as QueryDeepPartialEntity<ProductEntity>);
        if (changedFields.length > 0) {
          await this.outbox.enqueue(manager, {
            eventType: 'ProductUpdated',
            eventVersion: 1,
            aggregateType: 'Product',
            aggregateId: id,
            payload: {
              productId: id,
              changedFields,
              occurredAt: new Date().toISOString(),
            },
          });
        }
      });
    } catch (err) {
      this.handleUniqueViolation(err, input.slug ?? '');
    }
    return this.findOne(id);
  }

  // ── Status transition ────────────────────────────────────────────────────

  async transitionStatus(
    id: string,
    input: TransitionStatusInput,
    caller: CallerContext,
  ) {
    const product = await this.loadProductWithOwnership(id, caller);
    const currentStatus = product.status as ProductStatus;
    const newStatus = input.newStatus as ProductStatus;

    const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
    if (!allowed.includes(newStatus)) {
      throw new BadRequestException({
        code: 'INVALID_STATUS_TRANSITION',
        message: `Cannot transition product from ${currentStatus} to ${newStatus}. Allowed: [${allowed.join(', ')}].`,
        details: { current: currentStatus, requested: newStatus, allowed },
      });
    }

    if (newStatus === 'ACTIVE') {
      const skus = await this.db.getRepository(ProductSkuEntity).find({
        where: { productId: id, isDeleted: false, isActive: true },
      });
      const inventory = await this.getInventorySummaries(skus);
      if (
        skus.length === 0 ||
        skus.some(
          (sku) => inventory.get(sku.id)?.inventory_state !== 'DANG_CON_HANG',
        )
      ) {
        throw new BadRequestException({
          code: 'PRODUCT_INVENTORY_NOT_READY',
          message:
            'Sản phẩm chỉ có thể đăng bán sau khi tất cả SKU hoạt động đã được nhập kho và còn hàng.',
          details: {
            inventory_state: this.productInventoryState(inventory, skus),
          },
        });
      }
    }

    if (newStatus === 'ARCHIVED') {
      await this.checkNoActiveOrderReferences(id);
    }

    return await this.db.transaction(async (manager) => {
      await manager.getRepository(ProductEntity).update(id, {
        status: newStatus,
        updatedAt: new Date(),
      });

      await manager.getRepository(ProductStatusAuditEntity).save(
        manager.getRepository(ProductStatusAuditEntity).create({
          id: randomUUID(),
          productId: id,
          oldStatus: currentStatus,
          newStatus,
          changedBy: caller.userId,
          reason: input.reason ?? null,
        }),
      );

      await this.outbox.enqueue(manager, {
        eventType: 'ProductStatusChanged',
        eventVersion: 1,
        aggregateType: 'Product',
        aggregateId: id,
        payload: {
          productId: id,
          oldStatus: currentStatus,
          newStatus,
          sellerId: product.seller_id,
          changedBy: caller.userId,
          reason: input.reason ?? null,
          occurredAt: new Date().toISOString(),
        },
      });

      const updated = await manager
        .getRepository(ProductEntity)
        .findOneOrFail({ where: { id } });
      return {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        status: updated.status,
        seller_id: updated.sellerId,
        updated_at: updated.updatedAt,
      };
    });
  }

  private async checkNoActiveOrderReferences(productId: string): Promise<void> {
    try {
      const activeCount = await this.db
        .getRepository(ProductActiveReferenceEntity)
        .count({
          where: { productId, isActive: true },
        });
      if (activeCount > 0) {
        throw new ConflictException({
          code: 'PRODUCT_HAS_ACTIVE_REFERENCES',
          message:
            'Cannot archive or delete a product that has active orders or auctions. Wait for them to complete.',
        });
      }
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      const e = err as { code?: string };
      if (e.code === '42P01') {
        if (process.env.NODE_ENV === 'production') {
          this.logger.error(
            'catalog.product_active_references is missing in production. Apply catalog migration 011 before archive/delete can be trusted.',
          );
          throw new ConflictException({
            code: 'PRODUCT_REFERENCE_CHECK_UNAVAILABLE',
            message:
              'Reference availability check is temporarily unavailable. Please retry later.',
          });
        }
        this.logger.warn(
          `catalog.product_active_references missing (42P01); skipping AC4 check for product ${productId}.`,
        );
        return;
      }
      throw err;
    }
  }

  async remove(id: string, caller: CallerContext): Promise<void> {
    await this.loadProductWithOwnership(id, caller);
    await this.checkNoActiveOrderReferences(id);

    await this.db.transaction(async (manager) => {
      await manager.getRepository(ProductEntity).update(id, {
        isDeleted: true,
        updatedAt: new Date(),
      });
      await this.outbox.enqueue(manager, {
        eventType: 'ProductDeleted',
        eventVersion: 1,
        aggregateType: 'Product',
        aggregateId: id,
        payload: {
          productId: id,
          occurredAt: new Date().toISOString(),
        },
      });
    });
  }

  // ── Images (NEX-CAT-04) ─────────────────────────────────────────────────

  async addImage(
    productId: string,
    input: AddImageInput,
    caller: CallerContext,
  ) {
    const product = await this.loadProductWithOwnership(productId, caller);

    if (product.status === 'ARCHIVED') {
      throw new ConflictException({
        code: 'PRODUCT_ARCHIVED',
        message: 'Cannot modify images on an archived product.',
      });
    }

    const policy = await this.config.getImagePolicy();

    const currentCount = await this.db.getRepository(ProductImageEntity).count({
      where: { productId },
    });
    if (currentCount >= policy.maxCount) {
      throw new ConflictException({
        code: 'PRODUCT_IMAGE_LIMIT_EXCEEDED',
        message: `A product can have at most ${policy.maxCount} images.`,
        details: { maxCount: policy.maxCount, currentCount },
      });
    }

    const urlHost = this.extractUrlHost(input.url);
    if (!urlHost) {
      throw new BadRequestException({
        code: 'PRODUCT_IMAGE_URL_INVALID',
        message: 'url must be a valid http(s) URL.',
      });
    }
    const isManagedHost = policy.urlHostAllowlist.includes(urlHost);
    if (!policy.allowExternalUrl && !isManagedHost) {
      throw new BadRequestException({
        code: 'PRODUCT_IMAGE_URL_NOT_ALLOWED',
        message: `Image host "${urlHost}" is not allowed. Use a managed CDN host or set PRODUCT_IMAGE_ALLOW_EXTERNAL_URL=true.`,
        details: { host: urlHost, allowlist: policy.urlHostAllowlist },
      });
    }
    if (
      policy.requireStorageKeyForManaged &&
      isManagedHost &&
      !input.storageKey
    ) {
      throw new BadRequestException({
        code: 'PRODUCT_IMAGE_STORAGE_KEY_REQUIRED',
        message: 'Managed-CDN images must include a storageKey.',
      });
    }

    let normalizedMime: string | null = null;
    if (
      input.mimeType !== undefined &&
      input.mimeType !== null &&
      input.mimeType !== ''
    ) {
      normalizedMime = String(input.mimeType).trim().toLowerCase();
      if (!policy.allowedMimeTypes.includes(normalizedMime)) {
        throw new BadRequestException({
          code: 'PRODUCT_IMAGE_MIME_NOT_ALLOWED',
          message: `mimeType "${input.mimeType}" is not allowed.`,
          details: { allowed: policy.allowedMimeTypes },
        });
      }
    }

    if (input.sizeBytes !== undefined) {
      if (
        typeof input.sizeBytes !== 'number' ||
        !Number.isFinite(input.sizeBytes) ||
        input.sizeBytes < 0
      ) {
        throw new BadRequestException({
          code: 'PRODUCT_IMAGE_SIZE_INVALID',
          message: 'sizeBytes must be a non-negative number.',
        });
      }
      if (input.sizeBytes > policy.maxSizeBytes) {
        throw new BadRequestException({
          code: 'PRODUCT_IMAGE_TOO_LARGE',
          message: `Image size ${input.sizeBytes} bytes exceeds the ${policy.maxSizeBytes}-byte limit.`,
          details: {
            maxSizeBytes: policy.maxSizeBytes,
            sizeBytes: input.sizeBytes,
          },
        });
      }
    }

    if (input.isPrimary) {
      await this.db
        .getRepository(ProductImageEntity)
        .update({ productId }, { isPrimary: false });
    }

    const repo = this.db.getRepository(ProductImageEntity);
    const entity = await repo.save(
      repo.create({
        id: randomUUID(),
        productId,
        url: input.url.trim(),
        altText: input.altText ?? null,
        sortOrder: input.sortOrder ?? 0,
        isPrimary: input.isPrimary ?? false,
        storageKey: input.storageKey ?? null,
        mimeType: normalizedMime,
        sizeBytes:
          input.sizeBytes !== undefined ? String(input.sizeBytes) : null,
        checksum: input.checksum ? input.checksum.toLowerCase() : null,
      }),
    );

    return {
      id: entity.id,
      url: entity.url,
      alt_text: entity.altText,
      sort_order: entity.sortOrder,
      is_primary: entity.isPrimary,
      storage_key: entity.storageKey,
      mime_type: entity.mimeType,
      size_bytes: entity.sizeBytes,
      checksum: entity.checksum,
      created_at: entity.createdAt,
    };
  }

  /**
   * Update a product image without changing its storage metadata.
   */
  async updateImage(
    productId: string,
    imageId: string,
    input: Pick<AddImageInput, 'url' | 'altText' | 'sortOrder' | 'isPrimary'>,
    caller: CallerContext,
  ) {
    const product = await this.loadProductWithOwnership(productId, caller);
    if (product.status === 'ARCHIVED') {
      throw new ConflictException({
        code: 'PRODUCT_ARCHIVED',
        message: 'Cannot modify images on an archived product.',
      });
    }

    const policy = await this.config.getImagePolicy();
    if (input.url !== undefined) {
      const host = this.extractUrlHost(input.url);
      if (!host) {
        throw new BadRequestException({
          code: 'PRODUCT_IMAGE_URL_INVALID',
          message: 'url must be a valid HTTP(S) URL.',
        });
      }
      if (!policy.allowExternalUrl && !policy.urlHostAllowlist.includes(host)) {
        throw new BadRequestException({
          code: 'PRODUCT_IMAGE_HOST_NOT_ALLOWED',
          message: `Image host "${host}" is not allowed.`,
        });
      }
    }

    const repo = this.db.getRepository(ProductImageEntity);
    const image = await repo.findOne({ where: { id: imageId, productId } });
    if (!image) {
      throw new NotFoundException({
        code: 'PRODUCT_IMAGE_NOT_FOUND',
        message: 'Product image not found.',
      });
    }

    if (input.isPrimary) {
      await repo.update({ productId }, { isPrimary: false });
    }
    await repo.update(
      { id: imageId, productId },
      {
        ...(input.url !== undefined ? { url: input.url.trim() } : {}),
        ...(input.altText !== undefined ? { altText: input.altText } : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
        ...(input.isPrimary !== undefined
          ? { isPrimary: input.isPrimary }
          : {}),
      },
    );

    const updated = await repo.findOneOrFail({
      where: { id: imageId, productId },
    });
    return {
      id: updated.id,
      url: updated.url,
      alt_text: updated.altText,
      sort_order: updated.sortOrder,
      is_primary: updated.isPrimary,
      storage_key: updated.storageKey,
      mime_type: updated.mimeType,
      size_bytes: updated.sizeBytes,
      checksum: updated.checksum,
      created_at: updated.createdAt,
    };
  }

  /**
   * Remove a product image.
   *
   * NEX-CAT-04: distinguishes "image does not exist on this product" (404
   * PRODUCT_IMAGE_NOT_FOUND) from "delete succeeded". Ownership is enforced
   * via loadProductWithOwnership; ARCHIVED products are read-only.
   */
  async removeImage(
    productId: string,
    imageId: string,
    caller: CallerContext,
  ): Promise<void> {
    const product = await this.loadProductWithOwnership(productId, caller);

    if (product.status === 'ARCHIVED') {
      throw new ConflictException({
        code: 'PRODUCT_ARCHIVED',
        message: 'Cannot modify images on an archived product.',
      });
    }

    const repo = this.db.getRepository(ProductImageEntity);
    const image = await repo.findOne({ where: { id: imageId, productId } });
    if (!image) {
      throw new NotFoundException({
        code: 'PRODUCT_IMAGE_NOT_FOUND',
        message: 'Image was not found on this product.',
      });
    }

    await repo.delete({ id: imageId, productId });
    if (image.storageKey) {
      await this.imageUpload.remove(image.storageKey);
    }
  }

  // ── SKU management ──────────────────────────────────────────────────────

  async addSku(
    productId: string,
    input: CreateSkuInput,
    caller: CallerContext,
  ) {
    await this.loadProductWithOwnership(productId, caller);

    if (!this.isNonNegativeFinite(input.price)) {
      throw new BadRequestException({
        code: 'INVALID_PRICE',
        message: 'price must be a finite non-negative number.',
      });
    }
    if (
      input.compareAtPrice !== undefined &&
      !this.isNonNegativeFinite(input.compareAtPrice)
    ) {
      throw new BadRequestException({
        code: 'INVALID_COMPARE_AT_PRICE',
        message: 'compareAtPrice must be a finite non-negative number.',
      });
    }
    this.validateDimensions(input);

    const skuCode = input.skuCode.trim();
    if (!skuCode) {
      throw new BadRequestException({
        code: 'INVALID_SKU_CODE',
        message: 'skuCode must not be empty after trimming.',
      });
    }

    try {
      const repo = this.db.getRepository(ProductSkuEntity);
      const sku = await repo.save(
        repo.create({
          id: randomUUID(),
          productId,
          skuCode,
          attributes: input.attributes ?? {},
          price: String(input.price),
          compareAtPrice:
            input.compareAtPrice !== undefined
              ? String(input.compareAtPrice)
              : null,
          barcode: input.barcode ?? null,
          weightGrams:
            input.weightGrams !== undefined ? String(input.weightGrams) : null,
          lengthMm:
            input.lengthMm !== undefined ? String(input.lengthMm) : null,
          widthMm: input.widthMm !== undefined ? String(input.widthMm) : null,
          heightMm:
            input.heightMm !== undefined ? String(input.heightMm) : null,
          isActive: true,
        }),
      );

      return {
        id: sku.id,
        sku_code: sku.skuCode,
        attributes: sku.attributes,
        price: sku.price,
        compare_at_price: sku.compareAtPrice,
        barcode: sku.barcode,
        weight_grams: sku.weightGrams,
        length_mm: sku.lengthMm,
        width_mm: sku.widthMm,
        height_mm: sku.heightMm,
        is_active: sku.isActive,
        created_at: sku.createdAt,
        currency: CURRENCY,
      };
    } catch (err) {
      const e = err as { code?: string; constraint?: string; message?: string };
      if (e.code === '23505' || e.message?.includes('duplicate key')) {
        throw new ConflictException({
          code: 'SKU_CODE_CONFLICT',
          message: `SKU code "${skuCode}" is already in use.`,
        });
      }
      throw err;
    }
  }

  async updateSku(
    productId: string,
    skuId: string,
    input: UpdateSkuInput,
    caller: CallerContext,
  ) {
    const product = await this.loadProductWithOwnership(productId, caller);
    if (product.status === 'ARCHIVED') {
      throw new ConflictException({
        code: 'PRODUCT_ARCHIVED',
        message: 'Cannot modify SKUs on an archived product.',
      });
    }

    if (input.price !== undefined && !this.isNonNegativeFinite(input.price)) {
      throw new BadRequestException({
        code: 'INVALID_PRICE',
        message: 'price must be a finite non-negative number.',
      });
    }
    if (
      input.compareAtPrice !== undefined &&
      !this.isNonNegativeFinite(input.compareAtPrice)
    ) {
      throw new BadRequestException({
        code: 'INVALID_COMPARE_AT_PRICE',
        message: 'compareAtPrice must be a finite non-negative number.',
      });
    }
    this.validateDimensions(input);

    const repo = this.db.getRepository(ProductSkuEntity);
    const sku = await repo.findOne({
      where: { id: skuId, productId, isDeleted: false },
    });
    if (!sku) {
      throw new NotFoundException({
        code: 'SKU_NOT_FOUND',
        message: 'SKU not found.',
      });
    }

    const patch: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (input.skuCode !== undefined) {
      const skuCode = input.skuCode.trim();
      if (!skuCode) {
        throw new BadRequestException({
          code: 'INVALID_SKU_CODE',
          message: 'skuCode must not be empty after trimming.',
        });
      }
      patch.skuCode = skuCode;
    }
    if (input.attributes !== undefined) patch.attributes = input.attributes;
    if (input.price !== undefined) patch.price = String(input.price);
    if (input.compareAtPrice !== undefined) {
      patch.compareAtPrice = String(input.compareAtPrice);
    }
    if (input.barcode !== undefined) patch.barcode = input.barcode || null;
    if (input.weightGrams !== undefined)
      patch.weightGrams = String(input.weightGrams);
    if (input.lengthMm !== undefined) patch.lengthMm = String(input.lengthMm);
    if (input.widthMm !== undefined) patch.widthMm = String(input.widthMm);
    if (input.heightMm !== undefined) patch.heightMm = String(input.heightMm);

    try {
      await repo.update({ id: skuId, productId }, patch);
      const updated = await repo.findOneOrFail({
        where: { id: skuId, productId, isDeleted: false },
      });
      return {
        id: updated.id,
        sku_code: updated.skuCode,
        attributes: updated.attributes,
        price: updated.price,
        compare_at_price: updated.compareAtPrice,
        barcode: updated.barcode,
        weight_grams: updated.weightGrams,
        length_mm: updated.lengthMm,
        width_mm: updated.widthMm,
        height_mm: updated.heightMm,
        is_active: updated.isActive,
        created_at: updated.createdAt,
        updated_at: updated.updatedAt,
        currency: CURRENCY,
      };
    } catch (err) {
      const error = err as { code?: string; message?: string };
      if (error.code === '23505' || error.message?.includes('duplicate key')) {
        throw new ConflictException({
          code: 'SKU_CODE_CONFLICT',
          message: `SKU code "${input.skuCode}" is already in use.`,
        });
      }
      throw err;
    }
  }

  async removeSku(
    productId: string,
    skuId: string,
    caller: CallerContext,
  ): Promise<void> {
    await this.loadProductWithOwnership(productId, caller);
    const result = await this.db
      .getRepository(ProductSkuEntity)
      .update(
        { id: skuId, productId, isDeleted: false },
        { isDeleted: true, isActive: false, updatedAt: new Date() },
      );
    if (!result.affected) {
      throw new NotFoundException({
        code: 'SKU_NOT_FOUND',
        message: 'SKU not found.',
      });
    }
  }
}
