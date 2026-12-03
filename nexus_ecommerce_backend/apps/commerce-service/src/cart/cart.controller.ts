import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AddCartItemDto, UpdateCartItemDto } from './dto/cart-item.dto.js';
import { CartIdentityGuard } from './cart-identity.guard.js';
import { CartService } from './cart.service.js';
import type { CartRequest } from './cart-identity.guard.js';

@Controller('cart')
@UseGuards(CartIdentityGuard)
@ApiTags('Cart')
@ApiHeader({
  name: 'X-Guest-Cart-Token',
  required: false,
  description:
    'Required for subsequent guest-cart requests; returned when a guest cart is first created.',
})
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Get or create the active user or guest cart' })
  @ApiResponse({ status: 200, description: 'Cart retrieved.' })
  getCart(@Req() request: CartRequest) {
    return this.cartService.getCart(
      this.owner(request),
      this.guestToken(request),
    );
  }

  @Post('items')
  @ApiOperation({ summary: 'Add a SKU or increase its quantity in the cart' })
  @ApiBody({ type: AddCartItemDto })
  @ApiResponse({ status: 201, description: 'Cart item added.' })
  addItem(@Req() request: CartRequest, @Body() dto: AddCartItemDto) {
    return this.cartService.addItem(
      this.owner(request),
      dto,
      this.guestToken(request),
    );
  }

  @Patch('items/:skuId')
  @ApiOperation({ summary: 'Set the quantity of a cart SKU' })
  @ApiBody({ type: UpdateCartItemDto })
  @ApiResponse({ status: 200, description: 'Cart item updated.' })
  updateItem(
    @Req() request: CartRequest,
    @Param('skuId') skuId: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cartService.updateItem(
      this.owner(request),
      skuId,
      dto.quantity,
      this.guestToken(request),
    );
  }

  @Delete('items/:skuId')
  @ApiOperation({ summary: 'Remove a SKU from the cart' })
  @ApiResponse({ status: 200, description: 'Cart item removed.' })
  removeItem(@Req() request: CartRequest, @Param('skuId') skuId: string) {
    return this.cartService.removeItem(
      this.owner(request),
      skuId,
      this.guestToken(request),
    );
  }

  @Post('merge')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Merge an authenticated user guest cart into the user cart',
  })
  @ApiResponse({ status: 200, description: 'Guest cart merged.' })
  @ApiResponse({
    status: 401,
    description: 'Authentication or guest token is missing or invalid.',
  })
  @ApiResponse({
    status: 409,
    description:
      'A merged SKU quantity exceeds available stock or the configured limit.',
  })
  mergeGuestCart(@Req() request: CartRequest) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before merging a guest cart.',
      });
    }
    const guestToken = this.guestToken(request);
    if (!guestToken) {
      throw new UnauthorizedException({
        code: 'GUEST_CART_TOKEN_REQUIRED',
        message: 'X-Guest-Cart-Token is required to merge a guest cart.',
      });
    }
    return this.cartService.mergeGuestCart(request.user.id, guestToken);
  }

  private owner(request: CartRequest) {
    return request.user ? { userId: request.user.id } : {};
  }

  private guestToken(request: CartRequest): string | undefined {
    const token = request.headers['x-guest-cart-token'];
    return typeof token === 'string' ? token : undefined;
  }
}
