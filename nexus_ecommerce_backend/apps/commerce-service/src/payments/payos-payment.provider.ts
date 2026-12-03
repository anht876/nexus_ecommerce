import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PayOS } from '@payos/node';
import {
  PaymentProvider,
  CreatePaymentIntentRequest,
  CreatePaymentIntentResult,
  CreateRefundRequest,
  CreateRefundResult,
  ProviderPaymentLink,
  PaymentWebhookEvent,
} from './payment-provider.js';

/**
 * PayOS payment provider implementation.
 * Payment creation and webhook verification use the official @payos/node SDK.
 * Refund requests are not implemented yet.
 */
@Injectable()
export class PayOSPaymentProvider implements PaymentProvider {
  readonly name = 'payos';
  private client: PayOS;
  private readonly credentialsConfigured: boolean;

  constructor() {
    this.credentialsConfigured = Boolean(
      process.env.PAYOS_CLIENT_ID &&
      process.env.PAYOS_API_KEY &&
      process.env.PAYOS_CHECKSUM_KEY,
    );
    this.client = new PayOS({
      clientId: process.env.PAYOS_CLIENT_ID ?? '',
      apiKey: process.env.PAYOS_API_KEY ?? '',
      checksumKey: process.env.PAYOS_CHECKSUM_KEY ?? '',
      baseURL: process.env.PAYOS_BASE_URL ?? 'https://api-merchant.payos.vn',
    });
  }

  /**
   * Create a payment intent using PayOS `paymentRequests.create`.
   * The `CreatePaymentIntentRequest` fields are mapped to the SDK payload.
   */
  async createIntent(
    request: CreatePaymentIntentRequest,
  ): Promise<CreatePaymentIntentResult> {
    this.ensureConfigured();

    const amount = Number(request.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException({
        code: 'PAYMENT_AMOUNT_INVALID',
        message: 'PayOS requires a positive whole-number amount in VND.',
      });
    }

    const orderCode = this.toOrderCode(request.paymentId);
    const returnUrl = this.paymentResultUrl(
      process.env.PAYOS_RETURN_URL ?? 'http://localhost:3001/',
      request.orderId,
    );
    const cancelUrl = this.paymentResultUrl(
      process.env.PAYOS_CANCEL_URL ?? 'http://localhost:3001/',
      request.orderId,
      true,
    );
    const payload = {
      amount,
      orderCode,
      description: `Payment ${orderCode}`,
      returnUrl,
      cancelUrl,
    };
    const result = await this.client.paymentRequests.create(payload);
    return {
      providerReference: result.orderCode.toString(),
      status: 'PENDING',
      maskedMetadata: {
        paymentUrl: result.checkoutUrl,
        qrCode: result.qrCode,
      },
    };
  }

  async getPaymentLink(orderCode: number): Promise<ProviderPaymentLink> {
    this.ensureConfigured();
    const result = await this.client.paymentRequests.get(orderCode);
    return {
      orderCode: result.orderCode,
      status: result.status,
      amount: result.amount,
      amountPaid: result.amountPaid,
      amountRemaining: result.amountRemaining,
      createdAt: result.createdAt,
    };
  }

  async cancelPaymentLink(
    orderCode: number,
    reason?: string,
  ): Promise<ProviderPaymentLink> {
    this.ensureConfigured();
    const result = await this.client.paymentRequests.cancel(orderCode, reason);
    return {
      orderCode: result.orderCode,
      status: result.status,
      amount: result.amount,
      amountPaid: result.amountPaid,
      amountRemaining: result.amountRemaining,
      createdAt: result.createdAt,
    };
  }

  private toOrderCode(paymentId: string): number {
    const digest = createHash('sha256').update(paymentId).digest('hex');
    return Number.parseInt(digest.slice(0, 13), 16) + 1;
  }

  private paymentResultUrl(
    baseUrl: string,
    orderId: string,
    cancelled = false,
  ): string {
    const url = new URL(baseUrl);
    url.searchParams.set('view', 'payment-result');
    url.searchParams.set('orderId', orderId);
    if (cancelled) url.searchParams.set('cancelled', 'true');
    return url.toString();
  }

  private ensureConfigured(): void {
    if (!this.credentialsConfigured) {
      throw new ServiceUnavailableException({
        code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
        message:
          'Set PAYOS_CLIENT_ID, PAYOS_API_KEY, and PAYOS_CHECKSUM_KEY before using PayOS.',
      });
    }
  }

  /**
   * Refunds are not required for the current use‑case. Stub implementation.
   */
  async createRefund(
    _request: CreateRefundRequest,
  ): Promise<CreateRefundResult> {
    // You can integrate PayOS refund API here when needed.
    return {
      status: 'FAILED',
      failureCode: 'NOT_IMPLEMENTED',
    } as CreateRefundResult;
  }

  async verifyWebhookSignature(rawBody: Buffer): Promise<boolean> {
    try {
      const webhook = JSON.parse(rawBody.toString('utf8')) as Parameters<
        PayOS['webhooks']['verify']
      >[0];
      await this.client.webhooks.verify(webhook);
      return true;
    } catch {
      return false;
    }
  }

  parseWebhook(rawBody: Buffer): PaymentWebhookEvent {
    let webhook: Parameters<PayOS['webhooks']['verify']>[0];
    try {
      webhook = JSON.parse(rawBody.toString('utf8')) as Parameters<
        PayOS['webhooks']['verify']
      >[0];
    } catch {
      throw new BadRequestException({
        code: 'PAYMENT_WEBHOOK_INVALID_JSON',
        message: 'Malformed PayOS webhook JSON.',
      });
    }
    const data = webhook.data;
    const isSuccess = webhook.success && data.code === '00';
    return {
      eventId: data.reference || `${data.paymentLinkId}_${data.code}`,
      eventType: isSuccess ? 'payment.succeeded' : 'payment.failed',
      kind: 'PAYMENT',
      paymentReference: data.orderCode.toString(),
      orderId: '',
      amount: data.amount.toString(),
      currencyCode: data.currency,
      status: isSuccess ? 'SUCCEEDED' : 'FAILED',
      failureCode: isSuccess ? undefined : `PAYOS_${data.code}`,
    };
  }
}
