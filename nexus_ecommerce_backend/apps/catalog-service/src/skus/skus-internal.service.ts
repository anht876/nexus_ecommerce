import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isUUID } from 'class-validator';
import { ProductSkuEntity } from '../database/entities/product-sku.entity.js';
import { ProductImageEntity } from '../database/entities/product-image.entity.js';

export interface SkuInternalResponse {
  skuId: string;
  status: 'ACTIVE' | 'INACTIVE';
  unitPriceAmount: string;
  currencyCode: 'VND';
  productSnapshot: {
    productId: string;
    shopId?: string;
    name: string;
    skuCode: string;
    skuAttributes: Record<string, unknown>;
    imageUrl?: string;
    thumbnailUrl?: string;
  };
}

@Injectable()
export class SkusInternalService {
  constructor(private readonly db: DataSource) {}

  async lookupSkus(search?: string) {
    const query = this.db
      .getRepository(ProductSkuEntity)
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.product', 'p')
      .where('s.isDeleted = FALSE')
      .andWhere('p.isDeleted = FALSE');

    if (search?.trim()) {
      query.andWhere('(s.skuCode ILIKE :search OR p.name ILIKE :search)', {
        search: `%${search.trim()}%`,
      });
    }

    const rows = await query
      .select([
        's.id',
        's.skuCode',
        's.productId',
        's.isActive',
        'p.id',
        'p.name',
        'p.status',
      ])
      .orderBy('p.name', 'ASC')
      .addOrderBy('s.skuCode', 'ASC')
      .take(100)
      .getMany();

    return rows.map((sku) => ({
      skuId: sku.id,
      skuCode: sku.skuCode,
      productId: sku.productId,
      productName: sku.product.name,
      productStatus: sku.product.status,
      active: sku.isActive,
    }));
  }

  async listSellerSkus(sellerId: string) {
    if (!isUUID(sellerId, '4')) return [];

    const rows = await this.db
      .getRepository(ProductSkuEntity)
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.product', 'p')
      .where('p.sellerId = :sellerId', { sellerId })
      .andWhere('p.isDeleted = FALSE')
      .andWhere('s.isDeleted = FALSE')
      .select([
        's.id',
        's.skuCode',
        's.productId',
        's.isActive',
        'p.id',
        'p.name',
        'p.status',
      ])
      .orderBy('p.name', 'ASC')
      .addOrderBy('s.skuCode', 'ASC')
      .getMany();

    return rows.map((sku) => ({
      skuId: sku.id,
      skuCode: sku.skuCode,
      productId: sku.productId,
      productName: sku.product.name,
      active: sku.isActive && sku.product.status === 'ACTIVE',
    }));
  }

  async getActiveSkuSnapshot(skuId: string): Promise<SkuInternalResponse> {
    if (!isUUID(skuId, '4')) {
      throw new NotFoundException({
        code: 'SKU_NOT_FOUND',
        message: `SKU not found with id: ${skuId}`,
      });
    }

    const sku = await this.db
      .getRepository(ProductSkuEntity)
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.product', 'p')
      .where('s.id = :skuId', { skuId })
      .getOne();

    if (!sku || sku.isDeleted || !sku.product || sku.product.isDeleted) {
      throw new NotFoundException({
        code: 'SKU_NOT_FOUND',
        message: `SKU not found with id: ${skuId}`,
      });
    }

    const status: 'ACTIVE' | 'INACTIVE' =
      sku.isActive && sku.product.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';

    const [intPart] = String(sku.price).split('.');
    const unitPriceAmount = intPart && intPart.length > 0 ? intPart : '0';

    const imageRepository = this.db.getRepository(ProductImageEntity);
    const primaryImage = await imageRepository.findOne({
      where: { productId: sku.product.id, isPrimary: true },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    const productImage =
      primaryImage ??
      (await imageRepository.findOne({
        where: { productId: sku.product.id },
        order: { sortOrder: 'ASC', id: 'ASC' },
      }));

    const productSnapshot: SkuInternalResponse['productSnapshot'] = {
      productId: sku.product.id,
      name: sku.product.name,
      skuCode: sku.skuCode,
      skuAttributes: sku.attributes ?? {},
      ...(productImage?.url
        ? { imageUrl: productImage.url, thumbnailUrl: productImage.url }
        : {}),
    };
    if (sku.product.sellerId) {
      productSnapshot.shopId = sku.product.sellerId;
    }

    return {
      skuId: sku.id,
      status,
      unitPriceAmount,
      currencyCode: 'VND',
      productSnapshot,
    };
  }
}
