import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { ProductSkuEntity } from '../database/entities/product-sku.entity.js';
import { ProductImageEntity } from '../database/entities/product-image.entity.js';

export type SkuNotFoundReason =
  'SKU_NOT_FOUND' | 'PRODUCT_NOT_ACTIVE' | 'SKU_INACTIVE';

export interface SkuVerifyResultItem {
  skuId: string;
  found: boolean;
  sellable: boolean;
  reason?: SkuNotFoundReason;
  skuCode?: string;
  price?: number;
  compareAtPrice?: number;
  currency?: string;
  attributes?: Record<string, unknown>;
  primaryImageUrl?: string | null;
  productName?: string;
}

export interface SkuVerifyResponse {
  results: SkuVerifyResultItem[];
  summary: {
    requested: number;
    sellable: number;
    notSellable: number;
  };
}

@Injectable()
export class SkusService {
  constructor(private readonly db: DataSource) {}

  async verify(rawSkuIds: string[]): Promise<SkuVerifyResponse> {
    const seen = new Set<string>();
    const skuIds: string[] = [];
    for (const id of rawSkuIds) {
      if (!seen.has(id)) {
        seen.add(id);
        skuIds.push(id);
      }
    }

    const skus =
      skuIds.length > 0
        ? await this.db
            .getRepository(ProductSkuEntity)
            .createQueryBuilder('s')
            .innerJoinAndSelect('s.product', 'p')
            .where('s.id IN (:...skuIds)', { skuIds })
            .getMany()
        : [];

    const productIds = [...new Set(skus.map((s) => s.productId))];
    const primaryImages =
      productIds.length > 0
        ? await this.db.getRepository(ProductImageEntity).find({
            where: { productId: In(productIds), isPrimary: true },
          })
        : [];
    const imageMap = new Map<string, string>();
    for (const img of primaryImages) {
      imageMap.set(img.productId, img.url);
    }

    const skuMap = new Map<string, ProductSkuEntity>();
    for (const sku of skus) {
      skuMap.set(sku.id, sku);
    }

    const results: SkuVerifyResultItem[] = skuIds.map((skuId) => {
      const sku = skuMap.get(skuId);

      if (!sku || sku.isDeleted || !sku.product || sku.product.isDeleted) {
        return {
          skuId,
          found: false,
          sellable: false,
          reason: 'SKU_NOT_FOUND' as const,
        };
      }

      if (sku.product.status !== 'ACTIVE') {
        return {
          skuId,
          found: true,
          sellable: false,
          reason: 'PRODUCT_NOT_ACTIVE' as const,
        };
      }

      if (!sku.isActive) {
        return {
          skuId,
          found: true,
          sellable: false,
          reason: 'SKU_INACTIVE' as const,
        };
      }

      const item: SkuVerifyResultItem = {
        skuId,
        found: true,
        sellable: true,
        skuCode: sku.skuCode,
        price: Number(sku.price),
        currency: 'VND',
        attributes: sku.attributes ?? {},
        primaryImageUrl: imageMap.get(sku.productId) ?? null,
        productName: sku.product.name,
      };
      if (sku.compareAtPrice !== null && sku.compareAtPrice !== undefined) {
        item.compareAtPrice = Number(sku.compareAtPrice);
      }
      return item;
    });

    const sellableCount = results.filter((r) => r.sellable).length;
    return {
      results,
      summary: {
        requested: skuIds.length,
        sellable: sellableCount,
        notSellable: skuIds.length - sellableCount,
      },
    };
  }
}
