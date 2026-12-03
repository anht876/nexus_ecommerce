import {
  Controller,
  Get,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { SellerDashboardService } from './seller-dashboard.service.js';

@Controller('seller/dashboard')
@UseGuards(CartIdentityGuard)
@ApiTags('Seller Dashboard')
@ApiBearerAuth()
export class SellerDashboardController {
  constructor(private readonly dashboard: SellerDashboardService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Get seller dashboard summary' })
  getSummary(@Req() request: CartRequest) {
    return this.dashboard.getSummary(this.sellerId(request));
  }

  @Get('sales')
  @ApiOperation({ summary: 'Get seller dashboard sales time series' })
  getSales(
    @Req() request: CartRequest,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.dashboard.getSales(this.sellerId(request), fromDate, toDate);
  }

  @Get('orders')
  @ApiOperation({ summary: 'Get seller dashboard order metrics' })
  getOrders(@Req() request: CartRequest) {
    return this.dashboard.getOrdersMetrics(this.sellerId(request));
  }

  @Get('recent-orders')
  @ApiOperation({ summary: 'Get recent seller orders' })
  getRecentOrders(@Req() request: CartRequest) {
    return this.dashboard.getRecentOrders(this.sellerId(request));
  }

  @Get('top-products')
  @ApiOperation({ summary: 'Get seller top products' })
  getTopProducts(@Req() request: CartRequest) {
    return this.dashboard.getTopProducts(this.sellerId(request));
  }

  @Get('low-stock')
  @ApiOperation({ summary: 'Get seller low-stock products' })
  getLowStock(@Req() request: CartRequest) {
    return this.dashboard.getLowStock(this.sellerId(request));
  }

  private sellerId(request: CartRequest): string {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view dashboard data.',
      });
    }
    return request.user.id;
  }
}
