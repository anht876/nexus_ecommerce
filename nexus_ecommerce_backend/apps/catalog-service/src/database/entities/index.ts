import { CategoryEntity } from './category.entity.js';
import { ProductEntity } from './product.entity.js';
import { ProductSkuEntity } from './product-sku.entity.js';
import { ProductImageEntity } from './product-image.entity.js';
import { ProductStatusAuditEntity } from './product-status-audit.entity.js';
import { ProductActiveReferenceEntity } from './product-active-reference.entity.js';
import { OutboxEventEntity } from './outbox-event.entity.js';
import { CatalogConfigEntity } from './catalog-config.entity.js';
import { ProductCatalogProjectionEntity } from './product-catalog-projection.entity.js';

export * from './category.entity.js';
export * from './product.entity.js';
export * from './product-sku.entity.js';
export * from './product-image.entity.js';
export * from './product-status-audit.entity.js';
export * from './product-active-reference.entity.js';
export * from './outbox-event.entity.js';
export * from './catalog-config.entity.js';
export * from './product-catalog-projection.entity.js';

export const CATALOG_ENTITIES = [
  CategoryEntity,
  ProductEntity,
  ProductSkuEntity,
  ProductImageEntity,
  ProductStatusAuditEntity,
  ProductActiveReferenceEntity,
  OutboxEventEntity,
  CatalogConfigEntity,
  ProductCatalogProjectionEntity,
] as const;
