import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { CheckoutPricingService } from './checkout-pricing.service.js';
import { CheckoutConfirmationService } from './checkout-confirmation.service.js';
import { ConfirmCheckoutDto } from './dto/confirm-checkout.dto.js';
import { CreatePriceQuoteDto } from './dto/create-price-quote.dto.js';

@Controller('checkout')
@UseGuards(CartIdentityGuard)
@ApiTags('Checkout pricing')
@ApiBearerAuth()
export class CheckoutController {
  constructor(
    private readonly checkoutPricing: CheckoutPricingService,
    private readonly checkoutConfirmation: CheckoutConfirmationService,
  ) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Get a checkout session owned by the signed-in user',
  })
  @ApiResponse({
    status: 200,
    description: 'Checkout session and saved snapshots.',
  })
  @ApiResponse({
    status: 404,
    description: 'Checkout session was not found for this user.',
  })
  async getCheckout(
    @Req() request: CartRequest,
    @Param('id', ParseUUIDPipe) checkoutSessionId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before viewing checkout.',
      });
    }
    return this.checkoutConfirmation.get(request.user.id, checkoutSessionId);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirm checkout details and reserve inventory',
    description:
      'Rechecks cart ownership, active status, current Catalog prices and available stock before requesting an idempotent 30-minute inventory reservation from Fulfillment.',
  })
  @ApiBody({ type: ConfirmCheckoutDto })
  @ApiResponse({
    status: 200,
    description: 'Checkout details and inventory reservation confirmed.',
  })
  @ApiResponse({
    status: 409,
    description: 'The quote, cart, price, or available inventory changed.',
  })
  async confirmCheckout(
    @Req() request: CartRequest,
    @Param('id', ParseUUIDPipe) checkoutSessionId: string,
    @Body() dto: ConfirmCheckoutDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before confirming checkout.',
      });
    }
    return this.checkoutConfirmation.confirm(
      request.user.id,
      checkoutSessionId,
      dto,
    );
  }

  @Post('quote')
  @ApiOperation({
    summary: 'Revalidate cart prices and create a checkout price quote',
    description:
      'Calculates VND subtotal and optional promotion discount. Tax and shipping are explicitly deferred.',
  })
  @ApiBody({ type: CreatePriceQuoteDto })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique key for safely retrying this quote request.',
  })
  @ApiResponse({
    status: 201,
    description: 'Price quote created and stored as a checkout session.',
  })
  @ApiResponse({
    status: 401,
    description: 'A valid access token is required.',
  })
  @ApiResponse({
    status: 409,
    description: 'The cart changed during price validation.',
  })
  async createPriceQuote(
    @Req() request: CartRequest,
    @Body() dto: CreatePriceQuoteDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before creating a checkout price quote.',
      });
    }
    return this.checkoutPricing.createQuote(
      request.user.id,
      idempotencyKey ?? '',
      dto.promotionCode,
      dto.selectedCartItemIds,
      dto.directBuy,
    );
  }
}
