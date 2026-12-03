import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { AdminOrdersService } from './admin-orders.service.js';
import {
  AdminOrderRefundDto,
  AdminOrderStatusDto,
} from './dto/admin-order-actions.dto.js';
import { QueryAdminOrdersDto } from './dto/query-admin-orders.dto.js';

@ApiTags('Admin Orders')
@ApiBearerAuth()
@Controller('admin/orders')
@UseGuards(CartIdentityGuard)
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  private actor(request: CartRequest) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A valid access token is required.',
      });
    }
    if (!request.user.permissions.includes('ORDER.VIEW')) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'Admin Order Management requires ORDER.VIEW.',
      });
    }
    return request.user;
  }

  @Get()
  @ApiOperation({ summary: 'List all orders for Admin Order Management' })
  list(@Query() query: QueryAdminOrdersDto, @Req() request: CartRequest) {
    this.actor(request);
    return this.orders.list(query);
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'Get an order detail for Admin Order Management' })
  detail(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Req() request: CartRequest,
  ) {
    this.actor(request);
    return this.orders.detail(orderId);
  }

  @Patch(':orderId/status')
  @ApiOperation({
    summary: 'Update an order status within allowed transitions',
  })
  status(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: AdminOrderStatusDto,
    @Req() request: CartRequest,
  ) {
    return this.orders.updateStatus(orderId, dto, this.actor(request));
  }

  @Post(':orderId/cancel')
  @ApiOperation({ summary: 'Cancel an order as Admin' })
  cancel(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: CartRequest,
  ) {
    return this.orders.cancel(
      orderId,
      this.actor(request),
      idempotencyKey || '',
    );
  }

  @Post(':orderId/refunds')
  @ApiOperation({ summary: 'Request an order refund as Admin' })
  refund(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: AdminOrderRefundDto,
    @Req() request: CartRequest,
  ) {
    return this.orders.refund(
      orderId,
      this.actor(request),
      idempotencyKey || '',
      dto,
    );
  }
}
