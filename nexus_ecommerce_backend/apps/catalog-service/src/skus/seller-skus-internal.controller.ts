import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalServiceGuard } from './internal-service.guard.js';
import { SkusInternalService } from './skus-internal.service.js';

@ApiExcludeController()
@Controller('internal/sellers')
@UseGuards(InternalServiceGuard)
export class SellerSkusInternalController {
  constructor(private readonly svc: SkusInternalService) {}

  @Get(':sellerId/skus')
  listSellerSkus(@Param('sellerId') sellerId: string) {
    return this.svc.listSellerSkus(sellerId);
  }
}
