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
import { CompleteMockPaymentDto } from './dto/complete-mock-payment.dto.js';
import { CancelPaymentLinkDto } from './dto/cancel-payment-link.dto.js';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto.js';
import { PaymentIntentsService } from './payment-intents.service.js';

@Controller()
@UseGuards(CartIdentityGuard)
@ApiTags('Payments')
@ApiBearerAuth()
export class PaymentIntentsController {
  constructor(private readonly payments: PaymentIntentsService) {}

  @Get('orders/:orderId/payment-status')
  @ApiOperation({
    summary: 'Get the latest payment status for an owned order',
  })
  @ApiResponse({
    status: 200,
    description: 'Current payment and order payment status.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order was not found for this user.',
  })
  async getPaymentStatus(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before checking order payment status.',
      });
    }
    return this.payments.getOrderPaymentStatus(request.user.id, orderId);
  }

  @Get('payments/:orderCode')
  @ApiOperation({
    summary: 'Get an owned PayOS payment-link status by orderCode',
  })
  @ApiResponse({
    status: 200,
    description: 'Provider and local payment-link status.',
  })
  async getPayosPaymentLinkStatus(
    @Req() request: CartRequest,
    @Param('orderCode') orderCode: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before checking payment status.',
      });
    }
    return this.payments.getPayosPaymentLinkStatus(request.user.id, orderCode);
  }

  @Post('payments/:orderCode/cancel')
  @ApiOperation({
    summary: 'Cancel an owned pending PayOS payment link',
  })
  @ApiBody({ type: CancelPaymentLinkDto, required: false })
  @ApiResponse({
    status: 200,
    description: 'Payment link cancelled or already cancelled.',
  })
  @ApiResponse({
    status: 409,
    description: 'Payment link is no longer cancellable.',
  })
  async cancelPayosPaymentLink(
    @Req() request: CartRequest,
    @Param('orderCode') orderCode: string,
    @Body() dto?: CancelPaymentLinkDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before cancelling a payment.',
      });
    }
    return this.payments.cancelPayosPaymentLink(
      request.user.id,
      orderCode,
      dto?.reason,
    );
  }

  @Post('orders/:orderId/payment-intents')
  @ApiOperation({
    summary: 'Create an idempotent payment intent for an owned order',
    description:
      'Amount and currency are loaded from the order. Send only a payment method identifier; PAN, CVV, and provider credentials are not accepted.',
  })
  @ApiBody({ type: CreatePaymentIntentDto })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Stable key for safely retrying this payment intent request.',
  })
  @ApiResponse({
    status: 201,
    description: 'Payment intent created or replayed.',
  })
  @ApiResponse({ status: 409, description: 'Order or idempotency conflict.' })
  async create(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreatePaymentIntentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before creating a payment intent.',
      });
    }
    return this.payments.createIntent(
      request.user.id,
      orderId,
      idempotencyKey ?? '',
      dto,
    );
  }

  @Post('payments/:paymentId/mock/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Complete or fail a pending mock payment in non-production testing',
    description:
      'Transitions a MockPaymentProvider payment from PENDING to SUCCEEDED or FAILED and updates the owned order.',
  })
  @ApiBody({ type: CompleteMockPaymentDto })
  @ApiResponse({
    status: 200,
    description: 'Mock payment result applied or replayed idempotently.',
  })
  @ApiResponse({
    status: 409,
    description: 'Mock provider is inactive or payment state conflicts.',
  })
  async completeMockPayment(
    @Req() request: CartRequest,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: CompleteMockPaymentDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before completing a mock payment.',
      });
    }
    return this.payments.completeMockPayment(request.user.id, paymentId, dto);
  }
}
