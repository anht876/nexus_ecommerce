import { Module } from '@nestjs/common';
import { InternalServiceTokenGuard } from '../reservations/internal-service-token.guard.js';
import { WarehouseAllocationController } from './warehouse-allocation.controller.js';
import { WarehouseAllocationService } from './warehouse-allocation.service.js';

@Module({
  controllers: [WarehouseAllocationController],
  providers: [WarehouseAllocationService, InternalServiceTokenGuard],
  exports: [WarehouseAllocationService],
})
export class WarehouseAllocationModule {}
