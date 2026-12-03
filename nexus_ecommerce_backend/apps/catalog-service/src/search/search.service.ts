import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { DiscoveryProductsQueryDto } from './dto/discovery-products-query.dto.js';
import { SearchProductsQueryDto } from './dto/search-products-query.dto.js';
import { ProductCatalogProjectionEntity } from '../database/entities/product-catalog-projection.entity.js';

const MAX_PAGE_LIMIT = 100;
const DEFAULT_PAGE_LIMIT = 20;

const SORT_COLUMN_ALLOW_LIST: Record<string, string> = {
  relevance: 'popularity_score',
  popularity: 'popularity_score',
  price: 'min_price',
  name: 'product_name',
  createdAt: 'projected_at',
};

const DEFAULT_SORT_DIRECTION: Record<string, 'ASC' | 'DESC'> = {
  relevance: 'DESC',
  popularity: 'DESC',
  price: 'ASC',
  name: 'ASC',
  createdAt: 'DESC',
};

export interface ProductSearchItem {
  product_id: string;
  product_name: string;
  product_slug: string;
  category_id: string | null;
  category_name: string | null;
  brand: string | null;
  product_status: string;
  seller_id: string | null;
  min_price: string;
  max_price: string;
  primary_image_url: string | null;
  popularity_score: number;
  auction_ends_at: Date | string | null;
  sku_count: number;
  projected_at: Date | string;
}

@Injectable()
export class SearchService {
  constructor(private readonly db: DataSource) {}

  async searchProducts(query: SearchProductsQueryDto) {
    this.validatePriceRange(query);
    this.assertPublicStatus(query.status);

    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(
      MAX_PAGE_LIMIT,
      Math.max(1, query.limit ?? DEFAULT_PAGE_LIMIT),
    );
    const offset = (page - 1) * limit;

    const countQb = this.db
      .getRepository(ProductCatalogProjectionEntity)
      .createQueryBuilder('p');
    this.applySearchFilters(countQb, query);
    const countRes = await countQb
      .select('COUNT(DISTINCT p.productId)', 'total')
      .getRawOne<{ total: string }>();
    const total = Number(countRes?.total ?? 0);

    const dataQb = this.db
      .getRepository(ProductCatalogProjectionEntity)
      .createQueryBuilder('p');
    this.applySearchFilters(dataQb, query);
    this.applyProjectionSelection(dataQb);

    const sortBy = query.sortBy ?? 'relevance';
    const sortColumn = SORT_COLUMN_ALLOW_LIST[sortBy] ?? 'popularity_score';
    const direction =
      query.sortOrder ?? DEFAULT_SORT_DIRECTION[sortBy] ?? 'DESC';

    dataQb
      .orderBy(sortColumn, direction)
      .addOrderBy('p.productId', 'ASC')
      .offset(offset)
      .limit(limit);

    const items = await dataQb.getRawMany<ProductSearchItem>();

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async discoveryProducts(query: DiscoveryProductsQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(
      MAX_PAGE_LIMIT,
      Math.max(1, query.limit ?? DEFAULT_PAGE_LIMIT),
    );
    const offset = (page - 1) * limit;
    const mode = query.mode ?? 'POPULAR';

    const countQb = this.db
      .getRepository(ProductCatalogProjectionEntity)
      .createQueryBuilder('p');
    this.applyDiscoveryFilters(countQb, query.category, mode);
    const countRes = await countQb
      .select('COUNT(DISTINCT p.productId)', 'total')
      .getRawOne<{ total: string }>();
    const total = Number(countRes?.total ?? 0);

    const dataQb = this.db
      .getRepository(ProductCatalogProjectionEntity)
      .createQueryBuilder('p');
    this.applyDiscoveryFilters(dataQb, query.category, mode);
    this.applyProjectionSelection(dataQb);

    if (mode === 'AUCTION_ENDING_SOON') {
      dataQb.orderBy('auction_ends_at', 'ASC').addOrderBy('p.productId', 'ASC');
    } else {
      dataQb
        .orderBy('popularity_score', 'DESC')
        .addOrderBy('projected_at', 'DESC')
        .addOrderBy('p.productId', 'ASC');
    }

    dataQb.offset(offset).limit(limit);
    const items = await dataQb.getRawMany<ProductSearchItem>();

    return {
      mode,
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  private applySearchFilters(
    qb: SelectQueryBuilder<ProductCatalogProjectionEntity>,
    query: SearchProductsQueryDto,
  ): void {
    qb.where('p.isActive = TRUE').andWhere("p.productStatus = 'ACTIVE'");

    if (query.q?.trim()) {
      qb.andWhere('(p.productName ILIKE :q OR p.brand ILIKE :q)', {
        q: `%${query.q.trim()}%`,
      });
    }
    if (query.category) {
      qb.andWhere('p.categoryId = :category', { category: query.category });
    }
    if (query.minPrice !== undefined) {
      qb.andWhere('p.price >= :minPrice', { minPrice: query.minPrice });
    }
    if (query.maxPrice !== undefined) {
      qb.andWhere('p.price <= :maxPrice', { maxPrice: query.maxPrice });
    }
    if (query.sellerId) {
      qb.andWhere('p.sellerId = :sellerId', { sellerId: query.sellerId });
    }
    if (query.brand?.trim()) {
      qb.andWhere('p.brand ILIKE :brand', { brand: `%${query.brand.trim()}%` });
    }
  }

  private applyDiscoveryFilters(
    qb: SelectQueryBuilder<ProductCatalogProjectionEntity>,
    categoryId?: string,
    mode?: string,
  ): void {
    qb.where('p.isActive = TRUE').andWhere("p.productStatus = 'ACTIVE'");

    if (categoryId) {
      qb.andWhere('p.categoryId = :category', { category: categoryId });
    }
    if (mode === 'AUCTION_ENDING_SOON') {
      qb.andWhere('p.auctionEndsAt IS NOT NULL').andWhere(
        'p.auctionEndsAt > NOW()',
      );
    }
  }

  private applyProjectionSelection(
    qb: SelectQueryBuilder<ProductCatalogProjectionEntity>,
  ): void {
    qb.select('p.productId', 'product_id')
      .addSelect('MIN(p.productName)', 'product_name')
      .addSelect('MIN(p.productSlug)', 'product_slug')
      .addSelect('MIN(p.categoryId)', 'category_id')
      .addSelect('MIN(p.categoryName)', 'category_name')
      .addSelect('MIN(p.brand)', 'brand')
      .addSelect('MIN(p.productStatus)', 'product_status')
      .addSelect('MIN(p.sellerId)', 'seller_id')
      .addSelect('MIN(p.price)', 'min_price')
      .addSelect('MAX(p.price)', 'max_price')
      .addSelect('MIN(p.primaryImageUrl)', 'primary_image_url')
      .addSelect('MAX(p.popularityScore)', 'popularity_score')
      .addSelect('MIN(p.auctionEndsAt)', 'auction_ends_at')
      .addSelect('COUNT(*)::int', 'sku_count')
      .addSelect('MAX(p.projectedAt)', 'projected_at')
      .groupBy('p.productId');
  }

  private validatePriceRange(query: SearchProductsQueryDto): void {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException({
        code: 'SEARCH_PRICE_RANGE_INVALID',
        message: 'minPrice must be less than or equal to maxPrice.',
        details: { minPrice: query.minPrice, maxPrice: query.maxPrice },
      });
    }
  }

  private assertPublicStatus(status: string | undefined): void {
    if (status && status !== 'ACTIVE') {
      throw new BadRequestException({
        code: 'SEARCH_STATUS_NOT_PUBLIC',
        message:
          'The public search endpoint only returns ACTIVE products. ' +
          'Use the admin product list (GET /products with PRODUCT.LIST privilege) for other statuses.',
        details: { requested: status, allowed: ['ACTIVE'] },
      });
    }
  }
}
