import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { create, get, cancel, verify } = vi.hoisted(() => ({
  create: vi.fn(),
  get: vi.fn(),
  cancel: vi.fn(),
  verify: vi.fn(),
}));

vi.mock('@payos/node', () => ({
  PayOS: class {
    paymentRequests = { create, get, cancel };
    webhooks = { verify };
  },
}));

import { PayOSPaymentProvider } from './payos-payment.provider.js';

describe('PayOSPaymentProvider', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.stubEnv('PAYOS_CLIENT_ID', 'client-id');
    vi.stubEnv('PAYOS_API_KEY', 'api-key');
    vi.stubEnv('PAYOS_CHECKSUM_KEY', 'checksum-key');
    vi.stubEnv('PAYOS_RETURN_URL', 'https://shop.example/checkout');
    vi.stubEnv(
      'PAYOS_CANCEL_URL',
      'https://shop.example/checkout?cancelled=true',
    );
    create.mockReset();
    get.mockReset();
    cancel.mockReset();
    verify.mockReset();
    create.mockImplementation(async (request: Record<string, unknown>) => ({
      ...request,
      paymentLinkId: 'link-123',
      checkoutUrl: 'https://payos.example/checkout/link-123',
      qrCode: '000201-payos-qr',
    }));
    get.mockResolvedValue({
      orderCode: 123,
      status: 'PENDING',
      amount: 183960,
      amountPaid: 0,
      amountRemaining: 183960,
      createdAt: '2026-11-20T15:00:00.000Z',
    });
    cancel.mockResolvedValue({
      orderCode: 123,
      status: 'CANCELLED',
      amount: 183960,
      amountPaid: 0,
      amountRemaining: 183960,
      createdAt: '2026-11-20T15:00:00.000Z',
    });
  });

  it('creates a PayOS request with a stable numeric order code and valid URLs', async () => {
    const provider = new PayOSPaymentProvider();
    const request = {
      paymentId: '9a6fdc9a-3bd3-4f91-a456-402a3f981599',
      orderId: '00000000-0000-4000-8000-000000000008',
      amount: '183960.00',
      currencyCode: 'VND',
      paymentMethod: 'PAYOS',
      idempotencyKey: 'stable-key',
    };

    const result = await provider.createIntent(request);
    const payload = create.mock.calls[0][0] as Record<string, unknown>;

    expect(provider.name).toBe('payos');
    expect(payload).toMatchObject({
      amount: 183960,
      description: expect.stringMatching(/^Payment \d+$/),
      returnUrl:
        'https://shop.example/checkout?view=payment-result&orderId=00000000-0000-4000-8000-000000000008',
      cancelUrl:
        'https://shop.example/checkout?cancelled=true&view=payment-result&orderId=00000000-0000-4000-8000-000000000008',
    });
    expect(Number.isSafeInteger(Number(payload.orderCode))).toBe(true);
    expect(result).toMatchObject({
      status: 'PENDING',
      providerReference: String(payload.orderCode),
      maskedMetadata: {
        paymentUrl: 'https://payos.example/checkout/link-123',
        qrCode: '000201-payos-qr',
      },
    });

    await provider.createIntent(request);
    expect(create.mock.calls[1][0].orderCode).toBe(payload.orderCode);
  });

  it('verifies and parses PayOS webhook signatures and payment references', async () => {
    const provider = new PayOSPaymentProvider();
    const payload = {
      code: '00',
      desc: 'success',
      success: true,
      data: {
        orderCode: 123,
        amount: 183960,
        description: 'Payment 123',
        accountNumber: '123456',
        reference: 'transaction-123',
        transactionDateTime: '20261120220000',
        currency: 'VND',
        paymentLinkId: 'link-123',
        code: '00',
        desc: 'success',
      },
      signature: 'signed',
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    verify.mockResolvedValue(payload.data);

    await expect(
      provider.verifyWebhookSignature(rawBody, undefined, undefined, ''),
    ).resolves.toBe(true);
    expect(verify).toHaveBeenCalledWith(payload);
    expect(provider.parseWebhook(rawBody)).toMatchObject({
      eventId: 'transaction-123',
      eventType: 'payment.succeeded',
      paymentReference: '123',
      orderId: '',
      amount: '183960',
      currencyCode: 'VND',
      status: 'SUCCEEDED',
    });

    verify.mockRejectedValue(new Error('Invalid signature'));
    await expect(
      provider.verifyWebhookSignature(rawBody, undefined, undefined, ''),
    ).resolves.toBe(false);
  });

  it('looks up and cancels payment links using the PayOS orderCode', async () => {
    const provider = new PayOSPaymentProvider();

    await expect(provider.getPaymentLink(123)).resolves.toMatchObject({
      orderCode: 123,
      status: 'PENDING',
      amount: 183960,
      amountPaid: 0,
      amountRemaining: 183960,
    });
    expect(get).toHaveBeenCalledWith(123);

    await expect(
      provider.cancelPaymentLink(123, 'Customer requested cancellation.'),
    ).resolves.toMatchObject({ orderCode: 123, status: 'CANCELLED' });
    expect(cancel).toHaveBeenCalledWith(
      123,
      'Customer requested cancellation.',
    );
  });

  it('rejects invalid amounts before calling PayOS', async () => {
    const provider = new PayOSPaymentProvider();

    await expect(
      provider.createIntent({
        paymentId: 'payment-1',
        orderId: 'order-1',
        amount: '1.50',
        currencyCode: 'VND',
        paymentMethod: 'PAYOS',
        idempotencyKey: 'stable-key',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('reports missing PayOS credentials before making a provider request', async () => {
    vi.stubEnv('PAYOS_API_KEY', '');
    const provider = new PayOSPaymentProvider();

    await expect(
      provider.createIntent({
        paymentId: 'payment-1',
        orderId: 'order-1',
        amount: '100',
        currencyCode: 'VND',
        paymentMethod: 'PAYOS',
        idempotencyKey: 'stable-key',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(create).not.toHaveBeenCalled();
  });
});
