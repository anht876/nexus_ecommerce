import { createHash, createHmac } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CreatePaymentIntentRequest,
  CreatePaymentIntentResult,
  CreateRefundRequest,
  CreateRefundResult,
  PaymentProvider,
  PaymentWebhookEvent,
} from './payment-provider.js';

@Injectable()
export class VnpayPaymentProvider implements PaymentProvider {
  readonly name = 'vnpay';

  private readonly tmnCode: string;
  private readonly hashSecret: string;
  private readonly vnpUrl: string;
  private readonly returnUrl: string;

  constructor(private readonly config: ConfigService) {
    this.tmnCode = this.config.get<string>('VNPAY_TMN_CODE') || 'CGXZLS0Z';
    this.hashSecret =
      this.config.get<string>('VNPAY_HASH_SECRET') ||
      'XNBCJFAKAZQSGTARRLGCHVZWCIOIGSHN';
    this.vnpUrl =
      this.config.get<string>('VNPAY_URL') ||
      'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
    this.returnUrl =
      this.config.get<string>('VNPAY_RETURN_URL') ||
      'http://localhost:3000/api/v1/payments/vnpay/return';
  }

  /**
   * Builds the official VNPay redirect payment URL and signed HMAC-SHA512 hash.
   */
  async createIntent(
    request: CreatePaymentIntentRequest,
  ): Promise<CreatePaymentIntentResult> {
    const now = new Date();
    const createDate = this.formatDate(now);
    const expireDate = this.formatDate(
      new Date(now.getTime() + 15 * 60 * 1000),
    );
    // VNPay calculates amount multiplied by 100
    const vnpAmount = (BigInt(request.amount) * 100n).toString();
    const orderInfo = `Pay order ${request.orderId}`.slice(0, 255);
    const txnRef = `${request.orderId.slice(0, 8)}_${Date.now()}`;

    let vnpParams: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: this.tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: request.currencyCode === 'VND' ? 'VND' : 'VND',
      vnp_TxnRef: txnRef,
      vnp_OrderInfo: orderInfo,
      vnp_OrderType: 'other',
      vnp_Amount: vnpAmount,
      vnp_ReturnUrl: this.returnUrl,
      vnp_IpAddr: '127.0.0.1',
      vnp_CreateDate: createDate,
      vnp_ExpireDate: expireDate,
    };

    if (
      request.paymentMethod &&
      request.paymentMethod !== 'CARD' &&
      request.paymentMethod !== 'VNPAY'
    ) {
      vnpParams.vnp_BankCode = request.paymentMethod;
    }

    vnpParams = this.sortObject(vnpParams);

    const signData = this.stringifyParams(vnpParams);
    const hmac = createHmac('sha512', this.hashSecret);
    const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');
    vnpParams.vnp_SecureHash = signed;

    const paymentUrl = `${this.vnpUrl}?${this.stringifyParams(vnpParams)}`;

    return {
      providerReference: txnRef,
      status: 'PENDING',
      maskedMetadata: {
        brand: 'VNPAY',
        maskedAccount: '****1234',
        paymentUrl,
      },
    };
  }

  async createRefund(
    request: CreateRefundRequest,
  ): Promise<CreateRefundResult> {
    const reference = createHash('sha256')
      .update(request.refundId)
      .digest('hex')
      .slice(0, 24);
    return {
      providerRefundReference: `vnp_refund_${reference}`,
      status: 'PENDING',
    };
  }

  /**
   * Verifies VNPay return or IPN signature.
   */
  verifyWebhookSignature(
    rawBody: Buffer,
    signature: string | undefined,
    timestamp: string | undefined,
    secret: string,
  ): boolean {
    try {
      const data = JSON.parse(rawBody.toString('utf8')) as Record<
        string,
        unknown
      >;
      const secureHash =
        (typeof data.vnp_SecureHash === 'string'
          ? data.vnp_SecureHash
          : undefined) || signature;
      if (!secureHash) return false;
      if (
        typeof data.vnp_TmnCode === 'string' &&
        data.vnp_TmnCode !== this.tmnCode
      ) {
        return false;
      }

      const vnpData: Record<string, string> = {};
      for (const [key, value] of Object.entries(data)) {
        if (
          key.startsWith('vnp_') &&
          key !== 'vnp_SecureHash' &&
          key !== 'vnp_SecureHashType' &&
          value !== undefined &&
          value !== null &&
          value !== ''
        ) {
          vnpData[key] = String(value);
        }
      }

      const sorted = this.sortObject(vnpData);
      const signData = this.stringifyParams(sorted);
      const hmac = createHmac('sha512', this.hashSecret || secret);
      const expected = hmac
        .update(Buffer.from(signData, 'utf-8'))
        .digest('hex');

      return expected.toLowerCase() === secureHash.toLowerCase();
    } catch {
      return false;
    }
  }

  parseWebhook(rawBody: Buffer): PaymentWebhookEvent {
    let parsed: any;
    try {
      parsed = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException({
        code: 'PAYMENT_WEBHOOK_INVALID_JSON',
        message: 'Malformed VNPay webhook JSON',
      });
    }

    const isSuccess =
      parsed.vnp_ResponseCode === '00' &&
      (!parsed.vnp_TransactionStatus || parsed.vnp_TransactionStatus === '00');
    const amountInVnd = (BigInt(parsed.vnp_Amount || '0') / 100n).toString();
    const defaultEventId = `vnp_${parsed.vnp_TxnRef || 'unknown'}_${parsed.vnp_ResponseCode || 'NA'}_${parsed.vnp_TransactionNo || '0'}`;

    return {
      eventId: parsed.eventId || defaultEventId,
      eventType: isSuccess ? 'payment.succeeded' : 'payment.failed',
      kind: 'PAYMENT',
      paymentReference: parsed.vnp_TxnRef,
      orderId: parsed.orderId || parsed.vnp_TxnRef?.split('_')[0],
      amount: amountInVnd,
      currencyCode: 'VND',
      status: isSuccess ? 'SUCCEEDED' : 'FAILED',
      failureCode: isSuccess ? undefined : `VNPAY_${parsed.vnp_ResponseCode}`,
    };
  }

  private stringifyParams(params: Record<string, string>): string {
    return Object.entries(params)
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
  }

  private sortObject(obj: Record<string, string>): Record<string, string> {
    const sorted: Record<string, string> = {};
    const keys = Object.keys(obj).sort();
    for (const key of keys) {
      if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
        sorted[key] = encodeURIComponent(obj[key]).replace(/%20/g, '+');
      }
    }
    return sorted;
  }

  private formatDate(date: Date): string {
    // VNPay expects GMT+7 (Vietnam time) formatted as yyyyMMddHHmmss
    const vnDate = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    const yyyy = vnDate.getUTCFullYear().toString();
    const mm = (vnDate.getUTCMonth() + 1).toString().padStart(2, '0');
    const dd = vnDate.getUTCDate().toString().padStart(2, '0');
    const hh = vnDate.getUTCHours().toString().padStart(2, '0');
    const min = vnDate.getUTCMinutes().toString().padStart(2, '0');
    const ss = vnDate.getUTCSeconds().toString().padStart(2, '0');
    return `${yyyy}${mm}${dd}${hh}${min}${ss}`;
  }
}
