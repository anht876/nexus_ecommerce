import {
  Body,
  Controller,
  Headers,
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
import { CreateRefundDto } from './dto/create-refund.dto.js';
import { OrderPaymentOperationsService } from './order-payment-operations.service.js';

@Controller('orders')
@UseGuards(CartIdentityGuard)
@ApiBearerAuth()
@ApiTags('Order cancellation and refunds')
export class OrderPaymentOperationsController {
  constructor(private readonly operations: OrderPaymentOperationsService) {}

  @Post(':orderId/cash-on-delivery/confirm')
  @ApiOperation({
    summary: 'Confirm delivery and collect cash-on-delivery payment',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiResponse({
    status: 201,
    description: 'Cash-on-delivery payment confirmed or replayed.',
  })
  async confirmCashOnDelivery(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before confirming cash-on-delivery payment.',
      });
    }
    return this.operations.confirmCashOnDelivery(
      request.user.id,
      orderId,
      idempotencyKey ?? '',
    );
  }

  @Post(':orderId/cancel')
  @ApiOperation({
    summary: 'Cancel an eligible order and request a refund when paid',
    description:
      'Only the owning buyer may cancel. Processing/shipped/completed orders are not eligible for normal cancellation.',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiResponse({
    status: 201,
    description: 'Cancellation accepted or replayed.',
  })
  @ApiResponse({ status: 409, description: 'The order cannot be cancelled.' })
  async cancel(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before cancelling an order.',
      });
    }
    return this.operations.cancelOrder(
      request.user.id,
      orderId,
      idempotencyKey ?? '',
    );
  }

  @Post(':orderId/refunds')
  @ApiOperation({
    summary:
      'Request an idempotent full or partial refund for an eligible order',
  })
  @ApiBody({ type: CreateRefundDto })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiResponse({
    status: 201,
    description: 'Refund request accepted or replayed.',
  })
  @ApiResponse({
    status: 409,
    description: 'Order or refundable balance conflict.',
  })
  async refund(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateRefundDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before requesting a refund.',
      });
    }
    return this.operations.requestRefund(
      request.user.id,
      orderId,
      idempotencyKey ?? '',
      dto,
    );
  }
}
