import { Module } from '@nestjs/common';
import {
  InventoryController,
  InventoryReadController,
} from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { SellerInventoryController } from './seller-inventory.controller.js';

@Module({
  controllers: [
    InventoryController,
    InventoryReadController,
    SellerInventoryController,
  ],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
