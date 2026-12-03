import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PaymentWebhookService } from './payment-webhook.service.js';

@Controller('payments/vnpay')
@ApiTags('VNPay Callbacks')
export class VnpayCallbackController {
  constructor(private readonly webhooks: PaymentWebhookService) {}

  @Get('return')
  @ApiOperation({
    summary:
      'Handle VNPay browser return redirect and verify payment signature',
  })
  @ApiResponse({
    status: 200,
    description:
      'Verified VNPay return result and updated order/payment status.',
  })
  @ApiResponse({
    status: 401,
    description: 'VNPay callback signature is invalid.',
  })
  async handleReturn(@Query() query: Record<string, unknown>) {
    return this.webhooks.handleVnpayCallback(query, 'RETURN');
  }

  @Get('ipn')
  @ApiOperation({
    summary: 'Handle VNPay server-to-server IPN notification',
  })
  @ApiResponse({
    status: 200,
    description: 'VNPay IPN confirmation response ({ RspCode, Message }).',
  })
  async handleIpn(@Query() query: Record<string, unknown>) {
    return this.webhooks.handleVnpayCallback(query, 'IPN');
  }
}
