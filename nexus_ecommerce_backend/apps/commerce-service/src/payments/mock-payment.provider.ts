import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  CreateRefundRequest,
  CreateRefundResult,
  CreatePaymentIntentRequest,
  CreatePaymentIntentResult,
  PaymentProvider,
  PaymentWebhookEvent,
} from './payment-provider.js';

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'mock';

  async createIntent(
    request: CreatePaymentIntentRequest,
  ): Promise<CreatePaymentIntentResult> {
    const reference = createHash('sha256')
      .update(request.paymentId)
      .digest('hex')
      .slice(0, 24);

    return {
      providerReference: `mock_${reference}`,
      status: 'PENDING',
      maskedMetadata: { maskedAccount: '****' },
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
      providerRefundReference: `mock_refund_${reference}`,
      status: 'PENDING',
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer,
    signature: string | undefined,
    timestamp: string | undefined,
    secret: string,
  ): boolean {
    if (
      !signature ||
      !/^sha256=[a-f0-9]{64}$/i.test(signature) ||
      !timestamp ||
      !/^\d{10}$/.test(timestamp) ||
      !secret
    ) {
      return false;
    }

    const timestampSeconds = Number(timestamp);
    if (
      !Number.isSafeInteger(timestampSeconds) ||
      Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) > 300
    ) {
      return false;
    }

    const expected = createHmac('sha256', secret)
      .update(timestamp)
      .update('.')
      .update(rawBody)
      .digest();
    const provided = Buffer.from(signature.slice('sha256='.length), 'hex');
    return (
      expected.length === provided.length && timingSafeEqual(expected, provided)
    );
  }

  parseWebhook(rawBody: Buffer): PaymentWebhookEvent {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException({
        code: 'PAYMENT_WEBHOOK_INVALID_JSON',
        message: 'The signed payment webhook body is not valid JSON.',
      });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw this.invalidWebhook();
    }

    const body = parsed as Record<string, unknown>;
    const allowedKeys = new Set([
      'eventId',
      'eventType',
      'kind',
      'paymentReference',
      'refundReference',
      'orderId',
      'amount',
      'currencyCode',
      'status',
      'failureCode',
    ]);
    if (
      Object.keys(body).some((key) => !allowedKeys.has(key)) ||
      typeof body.eventId !== 'string' ||
      body.eventId.trim().length === 0 ||
      body.eventId.length > 255 ||
      typeof body.eventType !== 'string' ||
      body.eventType.length > 128 ||
      !/^[a-z][a-z0-9_.-]*$/.test(body.eventType) ||
      !['PAYMENT', 'REFUND'].includes(String(body.kind)) ||
      typeof body.paymentReference !== 'string' ||
      body.paymentReference.trim().length === 0 ||
      body.paymentReference.length > 255 ||
      typeof body.orderId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        body.orderId,
      ) ||
      typeof body.amount !== 'string' ||
      !/^[1-9]\d*$/.test(body.amount) ||
      typeof body.currencyCode !== 'string' ||
      !/^[A-Z]{3}$/.test(body.currencyCode) ||
      !['PENDING', 'SUCCEEDED', 'FAILED'].includes(String(body.status)) ||
      (body.failureCode !== undefined &&
        (typeof body.failureCode !== 'string' ||
          !/^[A-Z0-9_]{1,128}$/.test(body.failureCode)))
    ) {
      throw this.invalidWebhook();
    }

    const kind = body.kind as PaymentWebhookEvent['kind'];
    const status = body.status as PaymentWebhookEvent['status'];
    const expectedType = `${kind.toLowerCase()}.${status.toLowerCase()}`;
    if (
      body.eventType !== expectedType ||
      (kind === 'REFUND' &&
        (typeof body.refundReference !== 'string' ||
          body.refundReference.trim().length === 0 ||
          body.refundReference.length > 255)) ||
      (kind === 'PAYMENT' && body.refundReference !== undefined) ||
      (status === 'FAILED' && body.failureCode === undefined) ||
      (status !== 'FAILED' && body.failureCode !== undefined)
    ) {
      throw this.invalidWebhook();
    }

    return {
      eventId: body.eventId,
      eventType: body.eventType,
      kind,
      paymentReference: body.paymentReference,
      ...(typeof body.refundReference === 'string'
        ? { refundReference: body.refundReference }
        : {}),
      orderId: body.orderId,
      amount: body.amount,
      currencyCode: body.currencyCode,
      status,
      ...(typeof body.failureCode === 'string'
        ? { failureCode: body.failureCode }
        : {}),
    };
  }

  private invalidWebhook(): BadRequestException {
    return new BadRequestException({
      code: 'PAYMENT_WEBHOOK_INVALID',
      message: 'The signed payment webhook payload is invalid.',
    });
  }
}
