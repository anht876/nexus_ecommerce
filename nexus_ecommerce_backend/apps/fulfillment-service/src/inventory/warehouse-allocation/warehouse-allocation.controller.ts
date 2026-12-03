import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalServiceTokenGuard } from '../reservations/internal-service-token.guard.js';
import { PlanAllocationDto } from './dto/plan-allocation.dto.js';
import { WarehouseAllocationService } from './warehouse-allocation.service.js';

/**
 * NEX-FUL-04 — internal allocation planning endpoint.
 *
 * Route: POST /internal/inventory/allocations/plan  (NOT prefixed with /api/v1)
 * Consumer: Commerce / Auction services (X-Calling-Service + X-Service-Token).
 *
 * Read-only: returns the warehouse allocation plan for the given SKUs without
 * creating reservations or stock_allocations rows. The actual reserve flow
 * (POST /internal/inventory/reservations) performs the same plan internally.
 */
@ApiExcludeController()
@Controller('internal/inventory/allocations')
@UseGuards(InternalServiceTokenGuard)
export class WarehouseAllocationController {
  constructor(private readonly allocation: WarehouseAllocationService) {}

  @Post('plan')
  async plan(@Body() dto: PlanAllocationDto) {
    return this.allocation.plan({
      items: dto.items.map((item) => ({
        skuId: item.skuId,
        quantity: item.quantity,
        orderItemRef: item.orderItemRef,
      })),
    });
  }
}
