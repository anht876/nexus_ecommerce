import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  BadRequestException,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExcludeController,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { InternalServiceTokenGuard } from '../inventory/reservations/internal-service-token.guard.js';
import {
  ShipmentCreateDto,
  ShipmentEventDto,
  ShippingQuoteDto,
} from './shipping.dto.js';
import { ShippingService } from './shipping.service.js';

@ApiExcludeController()
@Controller('internal/shipping')
@UseGuards(InternalServiceTokenGuard)
export class InternalShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get('orders/:orderId')
  getOrderShipments(
    @Param('orderId') orderId: string,
    @Req() request: Request & { callingService?: string },
  ) {
    if (request.callingService !== 'commerce') {
      throw new ForbiddenException({
        code: 'INTERNAL_SERVICE_CALLER_FORBIDDEN',
        message: 'This shipment projection is reserved for Commerce Service.',
      });
    }
    return this.shipping.getOrderShipmentProjection(orderId);
  }

  @Post('shipments')
  createShipment(
    @Body() dto: ShipmentCreateDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: Request & { callingService?: string },
  ) {
    if (request.callingService !== 'commerce') {
      throw new ForbiddenException({
        code: 'INTERNAL_SERVICE_CALLER_FORBIDDEN',
        message: 'This shipment operation is reserved for Commerce Service.',
      });
    }
    return this.shipping.createShipment(dto, idempotencyKey);
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@ApiBearerAuth()
@ApiTags('Shipping')
export class ShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get('shipments')
  @RequirePrivileges('SHIPPING.VIEW_SHIPMENT')
  @ApiOperation({ summary: 'List shipments for an order' })
  list(
    @Query('orderId') orderId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    if (request.user.roles.includes('BUYER')) {
      throw new BadRequestException({
        code: 'BUYER_SHIPMENT_ACCESS_USE_ORDER_API',
        message: 'Buyers must access shipment tracking through the order API.',
      });
    }
    return this.shipping.listShipments(orderId);
  }

  @Get('shipments/:shipmentId')
  @RequirePrivileges('SHIPPING.VIEW_SHIPMENT')
  @ApiOperation({ summary: 'Get shipment details' })
  get(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    if (request.user.roles.includes('BUYER')) {
      throw new BadRequestException({
        code: 'BUYER_SHIPMENT_ACCESS_USE_ORDER_API',
        message: 'Buyers must access shipment tracking through the order API.',
      });
    }
    return this.shipping.getShipment(shipmentId);
  }

  @Post('shipments')
  @RequirePrivileges('SHIPPING.CREATE_SHIPMENT')
  @ApiOperation({ summary: 'Create a shipment after payment' })
  create(
    @Body() dto: ShipmentCreateDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.shipping.createShipment(dto, idempotencyKey);
  }

  @Post('shipments/:shipmentId/status')
  @RequirePrivileges('SHIPPING.UPDATE_STATUS')
  @ApiOperation({ summary: 'Apply an idempotent carrier status update' })
  updateStatus(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @Body() dto: ShipmentEventDto,
  ) {
    return this.shipping.updateShipmentStatus(shipmentId, dto);
  }

  @Get('shipments/:shipmentId/events')
  @RequirePrivileges('SHIPPING.VIEW_SHIPMENT')
  @ApiOperation({ summary: 'Get shipment tracking events' })
  events(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    if (request.user.roles.includes('BUYER')) {
      throw new BadRequestException({
        code: 'BUYER_SHIPMENT_ACCESS_USE_ORDER_API',
        message: 'Buyers must access shipment tracking through the order API.',
      });
    }
    return this.shipping.listEvents(shipmentId);
  }

  @Post('shipping/quotes')
  @RequirePrivileges('SHIPPING.QUOTE')
  @ApiOperation({ summary: 'Get available shipping quotes' })
  quote(@Body() dto: ShippingQuoteDto) {
    return this.shipping.getQuotes(dto);
  }
}
