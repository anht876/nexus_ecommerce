import { Module } from '@nestjs/common';
import { WarehouseAllocationModule } from '../warehouse-allocation/warehouse-allocation.module.js';
import { InternalServiceTokenGuard } from './internal-service-token.guard.js';
import { ReservationExpiryService } from './reservation-expiry.service.js';
import { ReservationsController } from './reservations.controller.js';
import { ReservationsService } from './reservations.service.js';

@Module({
  imports: [WarehouseAllocationModule],
  controllers: [ReservationsController],
  providers: [
    ReservationsService,
    ReservationExpiryService,
    InternalServiceTokenGuard,
  ],
  exports: [ReservationsService, ReservationExpiryService],
})
export class ReservationsModule {}
