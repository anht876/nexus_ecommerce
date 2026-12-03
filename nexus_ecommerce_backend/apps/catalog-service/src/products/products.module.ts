import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { ProductActiveReferencesConsumer } from './product-active-references.consumer.js';
import { CatalogConfigService } from '../common/catalog-config.service.js';
import { ProductImageUploadService } from './product-image-upload.service.js';
import { CatalogFulfillmentConfigService } from '../common/catalog-fulfillment-config.service.js';
import { FulfillmentInventoryClient } from './fulfillment-inventory.client.js';

@Module({
  controllers: [ProductsController],
  providers: [
    ProductImageUploadService,
    ProductsService,
    ProductActiveReferencesConsumer,
    CatalogConfigService,
    CatalogFulfillmentConfigService,
    FulfillmentInventoryClient,
  ],
  exports: [
    ProductsService,
    ProductActiveReferencesConsumer,
    CatalogConfigService,
    CatalogFulfillmentConfigService,
    FulfillmentInventoryClient,
    ProductImageUploadService,
  ],
})
export class ProductsModule {}
