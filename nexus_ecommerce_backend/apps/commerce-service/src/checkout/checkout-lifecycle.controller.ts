import {
  Body,
  ConflictException,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { CheckoutLifecycleService } from './checkout-lifecycle.service.js';
import { PaymentResultDto } from './dto/payment-result.dto.js';

@Controller()
@ApiTags('Checkout lifecycle')
export class CheckoutLifecycleController {
  constructor(
    private readonly lifecycle: CheckoutLifecycleService,
    private readonly config: ConfigService,
  ) {}

  @Post('checkout/:id/cancel')
  @UseGuards(CartIdentityGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cancel an open checkout and release its promotion reservation',
  })
  async cancel(
    @Req() request: CartRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A valid access token is required.',
      });
    }
    return this.lifecycle.cancel(request.user.id, id);
  }

  @Post('internal/checkout-sessions/:id/payment-result')
  @ApiOperation({
    summary: 'Trusted payment lifecycle callback',
    description:
      'Requires COMMERCE_PAYMENT_CALLBACK_SECRET. Success commits the reservation only after the linked order is marked PAID; terminal failure releases it.',
  })
  @ApiHeader({ name: 'X-Commerce-Payment-Secret', required: true })
  async paymentResult(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-commerce-payment-secret') secret: string | undefined,
    @Body() dto: PaymentResultDto,
  ) {
    const configuredSecret = this.config.get<string>(
      'COMMERCE_PAYMENT_CALLBACK_SECRET',
    );
    if (!configuredSecret) {
      throw new ServiceUnavailableException({
        code: 'PAYMENT_CALLBACK_NOT_CONFIGURED',
        message: 'The trusted payment callback is not configured.',
      });
    }
    const provided = Buffer.from(secret ?? '');
    const expected = Buffer.from(configuredSecret);
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    ) {
      throw new UnauthorizedException({
        code: 'PAYMENT_CALLBACK_UNAUTHORIZED',
        message: 'The payment callback credential is invalid.',
      });
    }
    if (dto.result === 'SUCCEEDED' && !dto.orderId) {
      throw new ConflictException({
        code: 'CHECKOUT_ORDER_REQUIRED',
        message: 'orderId is required for a successful payment result.',
      });
    }
    return this.lifecycle.recordPaymentResult(id, dto.result, dto.orderId);
  }
}
