import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { QuerySellerOrdersDto } from './dto/query-seller-orders.dto.js';
import { SellerOrdersService } from './seller-orders.service.js';

@Controller('seller/orders')
@UseGuards(CartIdentityGuard)
@ApiTags('Seller Orders')
@ApiBearerAuth()
export class SellerOrdersController {
  constructor(private readonly sellerOrdersService: SellerOrdersService) {}

  @Get()
  @ApiOperation({
    summary:
      'List orders containing items belonging to the authenticated seller',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of seller orders.' })
  async listOrders(
    @Req() request: CartRequest,
    @Query() query: QuerySellerOrdersDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view orders.',
      });
    }
    return this.sellerOrdersService.listOrders(request.user.id, query);
  }

  @Get('statistics')
  @ApiOperation({
    summary:
      'Get order statistics and count by status for the authenticated seller',
  })
  @ApiResponse({ status: 200, description: 'Seller order status statistics.' })
  async getStatistics(@Req() request: CartRequest) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view statistics.',
      });
    }
    return this.sellerOrdersService.getOrderStatistics(request.user.id);
  }

  @Get(':orderId')
  @ApiOperation({
    summary:
      'Get order details and items belonging to the authenticated seller',
  })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Seller order details with seller items.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order not found or no items belong to seller.',
  })
  async getOrderDetail(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view order details.',
      });
    }
    return this.sellerOrdersService.getOrderDetail(request.user.id, orderId);
  }

  @Get(':orderId/payment')
  @ApiOperation({
    summary: 'Get payment status of an order containing seller items',
  })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Order payment status.' })
  async getOrderPaymentStatus(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view payment status.',
      });
    }
    return this.sellerOrdersService.getOrderPaymentStatus(
      request.user.id,
      orderId,
    );
  }

  @Get(':orderId/invoices')
  @ApiOperation({
    summary: 'Get invoices related to an order containing seller items',
  })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Order invoices.' })
  async getOrderInvoices(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view invoices.',
      });
    }
    return this.sellerOrdersService.getOrderInvoices(request.user.id, orderId);
  }
}
