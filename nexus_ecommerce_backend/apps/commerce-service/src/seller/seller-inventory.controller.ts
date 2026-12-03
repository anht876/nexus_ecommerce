import {
  Controller,
  Get,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { QuerySellerInventoryDto } from './dto/query-seller-inventory.dto.js';
import { SellerDashboardService } from './seller-dashboard.service.js';

@Controller('seller/inventory')
@UseGuards(CartIdentityGuard)
@ApiTags('Seller Inventory')
@ApiBearerAuth()
export class SellerInventoryController {
  constructor(private readonly dashboard: SellerDashboardService) {}

  @Get()
  @ApiOperation({
    summary: 'Get inventory balances for the authenticated seller',
  })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number, minimum: 1 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
  })
  getInventory(
    @Req() request: CartRequest,
    @Query() query: QuerySellerInventoryDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in as a seller to view inventory.',
      });
    }

    return this.dashboard.getSellerInventory(request.user.id, query);
  }
}
