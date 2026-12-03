import { ConflictException } from '@nestjs/common';
import type { CatalogSkuSnapshot } from './catalog-sku.client.js';

export function assertNotSellerPurchase(
  userId: string,
  snapshot: CatalogSkuSnapshot,
): void {
  const sellerId = snapshot.productSnapshot.shopId;
  if (
    typeof sellerId === 'string' &&
    sellerId.trim() &&
    sellerId.trim() === userId.trim()
  ) {
    throw new ConflictException({
      code: 'CANNOT_PURCHASE_OWN_PRODUCT',
      message: 'Sellers cannot purchase their own products.',
    });
  }
}
