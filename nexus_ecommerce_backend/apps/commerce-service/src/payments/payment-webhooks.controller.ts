import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { RawBodyRequest } from '@nestjs/common';
import { PaymentWebhookService } from './payment-webhook.service.js';

@Controller('payments/webhooks')
@ApiTags('Payment webhooks')
export class PaymentWebhooksController {
  constructor(
    private readonly webhooks: PaymentWebhookService,
    private readonly config: ConfigService,
  ) {}

  @Post(':provider')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive a signed, idempotent payment provider event',
    description:
      'PayOS requests are verified using their signed webhook payload. Other providers use X-Payment-Signature and X-Payment-Timestamp.',
  })
  @ApiParam({ name: 'provider', example: 'payos' })
  @ApiHeader({ name: 'X-Payment-Signature', required: false })
  @ApiHeader({ name: 'X-Payment-Timestamp', required: false })
  @ApiBody({
    schema: {
      oneOf: [
        {
          type: 'object',
          required: [
            'eventId',
            'kind',
            'eventType',
            'paymentReference',
            'orderId',
            'amount',
            'currencyCode',
            'status',
          ],
          properties: {
            eventId: { type: 'string', maxLength: 255 },
            kind: { type: 'string', enum: ['PAYMENT'] },
            eventType: {
              type: 'string',
              enum: ['payment.pending', 'payment.succeeded', 'payment.failed'],
            },
            paymentReference: { type: 'string', maxLength: 255 },
            orderId: { type: 'string', format: 'uuid' },
            amount: { type: 'string', pattern: '^[1-9][0-9]*$' },
            currencyCode: { type: 'string', pattern: '^[A-Z]{3}$' },
            status: {
              type: 'string',
              enum: ['PENDING', 'SUCCEEDED', 'FAILED'],
            },
            failureCode: { type: 'string', maxLength: 128 },
          },
        },
        {
          type: 'object',
          required: [
            'eventId',
            'kind',
            'eventType',
            'paymentReference',
            'refundReference',
            'orderId',
            'amount',
            'currencyCode',
            'status',
          ],
          properties: {
            eventId: { type: 'string', maxLength: 255 },
            kind: { type: 'string', enum: ['REFUND'] },
            eventType: {
              type: 'string',
              enum: ['refund.pending', 'refund.succeeded', 'refund.failed'],
            },
            paymentReference: { type: 'string', maxLength: 255 },
            refundReference: { type: 'string', maxLength: 255 },
            orderId: { type: 'string', format: 'uuid' },
            amount: { type: 'string', pattern: '^[1-9][0-9]*$' },
            currencyCode: { type: 'string', pattern: '^[A-Z]{3}$' },
            status: {
              type: 'string',
              enum: ['PENDING', 'SUCCEEDED', 'FAILED'],
            },
            failureCode: { type: 'string', maxLength: 128 },
          },
        },
      ],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Event accepted or acknowledged as a duplicate.',
  })
  @ApiResponse({
    status: 401,
    description: 'Webhook signature is invalid or stale.',
  })
  async receive(
    @Param('provider') providerName: string,
    @Headers('x-payment-signature') signature: string | undefined,
    @Headers('x-payment-timestamp') timestamp: string | undefined,
    @Headers('x-request-id') requestId: string | undefined,
    @Req() request: RawBodyRequest<Request>,
  ) {
    const secret = this.config.get<string>('PAYMENT_WEBHOOK_SECRET');
    if (
      providerName.trim().toLowerCase() !== 'payos' &&
      (!secret || Buffer.byteLength(secret, 'utf8') < 32)
    ) {
      throw new ServiceUnavailableException({
        code: 'PAYMENT_WEBHOOK_NOT_CONFIGURED',
        message:
          'The payment webhook secret must be configured with at least 32 bytes.',
      });
    }
    const rawBody = request.rawBody;
    if (!rawBody) {
      throw new ServiceUnavailableException({
        code: 'PAYMENT_WEBHOOK_RAW_BODY_UNAVAILABLE',
        message: 'Raw request body capture is required for signature checks.',
      });
    }
    if (
      !(await this.webhooks.verifySignature(
        providerName,
        rawBody,
        signature,
        timestamp,
        secret ?? '',
        requestId,
      ))
    ) {
      throw new UnauthorizedException({
        code: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        message: 'The payment webhook signature is invalid or expired.',
      });
    }
    return this.webhooks.process(providerName.trim().toLowerCase(), rawBody);
  }
}
