import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { AuctionOrderAddressDto } from './auction-order-address.dto.js';
import { AuctionOrderService } from './auction-order.service.js';

@Controller('auction-orders')
@ApiTags('Auction orders')
@UseGuards(CartIdentityGuard)
@ApiBearerAuth()
export class AuctionOrderAddressController {
  constructor(private readonly orders: AuctionOrderService) {}

  @Post(':auctionId/address')
  @ApiOperation({
    summary: 'Submit shipping address for an auction won by the current buyer',
  })
  @ApiBadRequestResponse({ description: 'Address or auction ID is invalid.' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required.' })
  @ApiForbiddenResponse({
    description: 'The caller is not the auction winner.',
  })
  @ApiNotFoundResponse({
    description: 'The winning auction request was not found.',
  })
  @ApiConflictResponse({
    description: 'The payment deadline passed or order cannot be created.',
  })
  async submitAddress(
    @Req() request: CartRequest,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Body() dto: AuctionOrderAddressDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A valid access token is required.',
      });
    }
    return this.orders.createOrder(request.user.id, auctionId, dto.address);
  }
}
