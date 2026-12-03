import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalServiceTokenGuard } from './reservations/internal-service-token.guard.js';
import { InventoryService } from './inventory.service.js';

@ApiExcludeController()
@Controller('internal/inventory')
@UseGuards(InternalServiceTokenGuard)
export class SellerInventoryController {
  constructor(private readonly svc: InventoryService) {}

  @Get('balances')
  listBalances(@Query('skuIds') skuIds?: string) {
    const ids =
      skuIds
        ?.split(',')
        .map((skuId) => skuId.trim())
        .filter(Boolean) ?? [];
    return this.svc.listBalancesBySkuIds(ids);
  }
}
