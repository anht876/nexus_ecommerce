import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { PaymentIntentsService } from './payment-intents.service.js';
import { PaymentProvider } from './payment-provider.js';

function makeService(
  options: {
    buyerId?: string;
    status?: string;
    cancelStatus?: 'PENDING' | 'CANCELLED';
  } = {},
) {
  const payment = {
    id: 'payment-1',
    order_id: 'order-1',
    provider: 'payos',
    provider_payment_id: '12345',
    attempt_number: 1,
    status: options.status ?? 'PENDING',
    currency_code: 'VND',
    amount: '183960',
    payment_method: 'PAYOS',
    failure_code: null,
    provider_metadata: {},
    buyer_user_id: options.buyerId ?? 'user-1',
  };
  const managerQuery = vi.fn(async (sql: string) => {
    if (sql.includes("SET status = 'CANCELLED'")) {
      payment.status = 'CANCELLED';
      return [{ ...payment }];
    }
    if (sql.includes('SELECT status FROM commerce.payments')) {
      return [{ status: payment.status }];
    }
    if (sql.includes('FROM commerce.orders')) {
      return [{ checkout_session_id: 'checkout-1' }];
    }
    if (sql.includes('FROM commerce.checkout_sessions')) {
      return [{ inventory_reservation_id: null }];
    }
    if (sql.includes('UPDATE commerce.checkout_sessions')) return [];
    if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
    throw new Error(`Unexpected transaction query: ${sql}`);
  });
  const db = {
    query: vi.fn(async (sql: string) => {
      if (
        sql.includes("p.provider = 'payos'") ||
        sql.includes("LOWER(p.provider) = 'payos'")
      ) {
        return [{ ...payment }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    }),
    transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
      callback({ query: managerQuery } as unknown as EntityManager),
  } as unknown as DataSource;
  const provider = {
    name: 'payos',
    createIntent: vi.fn(async () => ({
      providerReference: '12345',
      status: 'PENDING' as const,
    })),
    createRefund: vi.fn(async () => ({ status: 'FAILED' as const })),
    getPaymentLink: vi.fn(async () => ({
      orderCode: 12345,
      status: 'PENDING' as const,
      amount: 183960,
      amountPaid: 0,
      amountRemaining: 183960,
      createdAt: '2026-11-20T15:00:00.000Z',
    })),
    cancelPaymentLink: vi.fn(async () => ({
      orderCode: 12345,
      status: options.cancelStatus ?? 'CANCELLED',
      amount: 183960,
      amountPaid: 0,
      amountRemaining: 183960,
      createdAt: '2026-11-20T15:00:00.000Z',
    })),
    verifyWebhookSignature: vi.fn(() => false),
    parseWebhook: vi.fn(() => {
      throw new Error('Not used in payment-link tests');
    }),
  } satisfies PaymentProvider;

  return {
    service: new PaymentIntentsService(db, provider),
    provider,
    managerQuery,
  };
}

describe('PayOS payment-link operations', () => {
  it('looks up an owned payment link by orderCode', async () => {
    const { service, provider } = makeService();

    await expect(
      service.getPayosPaymentLinkStatus('user-1', '12345'),
    ).resolves.toMatchObject({
      orderId: 'order-1',
      orderCode: 12345,
      status: 'PENDING',
      localStatus: 'PENDING',
      amount: 183960,
      amountRemaining: 183960,
    });
    expect(provider.getPaymentLink).toHaveBeenCalledWith(12345);
  });

  it('does not expose another user payment link', async () => {
    const { service, provider } = makeService({ buyerId: 'other-user' });

    await expect(
      service.getPayosPaymentLinkStatus('user-1', '12345'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(provider.getPaymentLink).not.toHaveBeenCalled();
  });

  it('cancels the provider link before marking the local payment cancelled', async () => {
    const { service, provider, managerQuery } = makeService();

    await expect(
      service.cancelPayosPaymentLink('user-1', '12345', 'Customer request.'),
    ).resolves.toMatchObject({
      paymentId: 'payment-1',
      orderId: 'order-1',
      orderCode: 12345,
      status: 'CANCELLED',
      duplicate: false,
    });
    expect(provider.cancelPaymentLink).toHaveBeenCalledWith(
      12345,
      'Customer request.',
    );
    expect(managerQuery).toHaveBeenCalled();
  });

  it('replays an already-cancelled payment without another provider call', async () => {
    const { service, provider } = makeService({ status: 'CANCELLED' });

    await expect(
      service.cancelPayosPaymentLink('user-1', '12345'),
    ).resolves.toMatchObject({
      status: 'CANCELLED',
      duplicate: true,
    });
    expect(provider.cancelPaymentLink).not.toHaveBeenCalled();
  });

  it('does not change local state when PayOS declines cancellation', async () => {
    const { service, provider, managerQuery } = makeService({
      cancelStatus: 'PENDING',
    });

    await expect(
      service.cancelPayosPaymentLink('user-1', '12345'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(managerQuery).not.toHaveBeenCalled();
  });

  it('rejects cancelling a payment that is no longer pending', async () => {
    const { service, provider } = makeService({ status: 'SUCCEEDED' });

    await expect(
      service.cancelPayosPaymentLink('user-1', '12345'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(provider.cancelPaymentLink).not.toHaveBeenCalled();
  });
});
