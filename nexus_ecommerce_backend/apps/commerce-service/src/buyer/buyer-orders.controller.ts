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
import { QueryBuyerOrdersDto } from './dto/query-buyer-orders.dto.js';
import { BuyerOrdersService } from './buyer-orders.service.js';

@Controller('orders')
@UseGuards(CartIdentityGuard)
@ApiBearerAuth()
@ApiTags('Buyer Orders')
export class BuyerOrdersController {
  constructor(private readonly orders: BuyerOrdersService) {}

  @Get()
  @ApiOperation({ summary: 'List orders owned by the authenticated buyer' })
  @ApiResponse({ status: 200, description: 'Paginated buyer order history.' })
  async list(@Req() request: CartRequest, @Query() query: QueryBuyerOrdersDto) {
    return this.orders.listOrders(this.requireUser(request), query);
  }

  @Get(':orderId/status-history')
  @ApiOperation({ summary: 'Get status history for an owned order' })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  async statusHistory(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.getStatusHistory(this.requireUser(request), orderId);
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'Get details for an owned order' })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Buyer order detail.' })
  async detail(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.getOrderDetail(this.requireUser(request), orderId);
  }

  private requireUser(request: CartRequest): string {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before viewing orders.',
      });
    }
    return request.user.id;
  }
}
