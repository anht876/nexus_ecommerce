import {
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import { InternalServiceTokenGuard } from './internal-service-token.guard.js';
import { ReservationsService } from './reservations.service.js';

/**
 * NEX-FUL-03 — internal inventory reservation endpoints used by Commerce
 * (and later Auction). Deliberately excluded from public Swagger and not
 * proxied by the public API Gateway route table.
 *
 * Contract (per docs/fulfillment-service-guide.md):
 *   POST   /internal/inventory/reservations                → 201 { data: { reservationId, expiresAt, status } }
 *   DELETE /internal/inventory/reservations/:reservationId → 200 { data: { released: true } }
 *   POST   /internal/inventory/reservations/:reservationId/commit → 200 { data: { status, committedAt } }
 *
 * The `internal/*` prefix is excluded from the `/api/v1` global prefix in main.ts
 * so callers hit these paths directly at http://{host}:3105/internal/...
 */
@ApiExcludeController()
@Controller('internal/inventory/reservations')
@UseGuards(InternalServiceTokenGuard)
export class ReservationsController {
  constructor(private readonly svc: ReservationsService) {}

  @Post()
  async reserve(
    @Body() dto: CreateReservationDto,
    @Req() request: Request & { callingService?: string },
  ) {
    return this.svc.reserve(dto, request.callingService ?? 'unknown');
  }

  @Delete(':reservationId')
  @HttpCode(HttpStatus.OK)
  async release(
    @Param('reservationId', new ParseUUIDPipe({ version: '4' }))
    reservationId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.svc.release(reservationId, idempotencyKey);
  }

  @Post(':reservationId/commit')
  @HttpCode(HttpStatus.OK)
  async commit(
    @Param('reservationId', new ParseUUIDPipe({ version: '4' }))
    reservationId: string,
  ) {
    return this.svc.commit(reservationId);
  }
}
