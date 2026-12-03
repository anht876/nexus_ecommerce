import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalServiceGuard } from './internal-service.guard.js';
import { SkusInternalService } from './skus-internal.service.js';

/**
 * NEX-CAT-INTERNAL — service-to-service SKU snapshot.
 *
 * Route: GET /internal/skus/:skuId  (NOT prefixed with /api/v1, see main.ts)
 * Consumer: Commerce Service (`apps/commerce-service/src/cart/catalog-sku.client.ts`).
 *
 * Excluded from the public Swagger document — internal callers should rely on
 * the OpenAPI files published by the Commerce team instead.
 */
@ApiExcludeController()
@Controller('internal/skus')
@UseGuards(InternalServiceGuard)
export class SkusInternalController {
  constructor(private readonly svc: SkusInternalService) {}

  @Get(':skuId')
  async getSku(@Param('skuId') skuId: string) {
    return this.svc.getActiveSkuSnapshot(skuId);
  }
}
