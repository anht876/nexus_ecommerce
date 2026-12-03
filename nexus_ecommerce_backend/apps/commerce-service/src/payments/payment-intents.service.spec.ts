import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto.js';
import { PaymentIntentsService } from './payment-intents.service.js';
import {
  CreatePaymentIntentRequest,
  CreatePaymentIntentResult,
  PaymentProvider,
  PaymentProviderError,
} from './payment-provider.js';

const order = {
  id: 'order-1',
  buyer_user_id: 'user-1',
  status: 'PENDING_PAYMENT',
  payment_status: 'UNPAID',
  currency_code: 'VND',
  total_amount: '150000',
  is_payment_expired: false,
};

function makeService(
  providerResult: CreatePaymentIntentResult | Error = {
    providerReference: 'mock_payment_1',
    status: 'PENDING',
    maskedMetadata: { maskedAccount: '****' },
  },
) {
  let payment: Record<string, unknown> | undefined;
  const query = vi.fn(async (sql: string, parameters: unknown[] = []) => {
    if (sql.includes('FROM commerce.orders')) return [{ ...order }];
    if (
      sql.includes('FROM commerce.payments') &&
      sql.includes('idempotency_scope')
    ) {
      return payment ? [{ ...payment }] : [];
    }
    if (sql.includes('MAX(attempt_number)')) return [{ next_attempt: 1 }];
    if (sql.includes("status IN ('PENDING', 'AUTHORIZED')")) return [];
    if (sql.includes('INSERT INTO commerce.payments')) {
      payment = {
        id: parameters[0],
        order_id: parameters[1],
        provider: parameters[2],
        attempt_number: parameters[3],
        status: 'PENDING',
        currency_code: parameters[4],
        amount: parameters[5],
        payment_method: parameters[6],
        failure_code: null,
        provider_payment_id: null,
        provider_metadata: {},
      };
      return [{ ...payment }];
    }
    if (sql.includes('UPDATE commerce.payments')) {
      payment = {
        ...payment,
        provider_payment_id: parameters[1] ?? payment?.provider_payment_id,
        status: sql.includes("SET status = 'PENDING'")
          ? 'PENDING'
          : parameters[2],
        failure_code: sql.includes("SET status = 'PENDING'")
          ? parameters[1]
          : parameters[3],
        provider_metadata: sql.includes("SET status = 'PENDING'")
          ? payment?.provider_metadata
          : JSON.parse(String(parameters[4])),
      };
      return [{ ...payment }];
    }
    if (sql.includes('UPDATE commerce.payment_reconciliations')) return [];
    if (sql.includes('INSERT INTO commerce.payment_reconciliations')) return [];
    if (sql.includes('INSERT INTO commerce.event_outbox')) return [];
    if (sql.includes('INSERT INTO commerce.outbox_events')) return [];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const manager = { query } as unknown as EntityManager;
  const db = {
    transaction: <T>(callback: (entityManager: EntityManager) => Promise<T>) =>
      callback(manager),
    query,
  } as unknown as DataSource;
  const provider = {
    name: 'mock',
    createIntent: vi.fn(
      async (
        _request: CreatePaymentIntentRequest,
      ): Promise<CreatePaymentIntentResult> => {
        if (providerResult instanceof Error) throw providerResult;
        return providerResult;
      },
    ),
    createRefund: vi.fn(async () => ({
      providerRefundReference: 'mock_refund_1',
      status: 'PENDING' as const,
    })),
    verifyWebhookSignature: vi.fn(() => false),
    parseWebhook: vi.fn(() => {
      throw new Error('Not used by payment intent tests');
    }),
  } satisfies PaymentProvider;
  const service = new PaymentIntentsService(db, provider);
  return { service, query, provider };
}

const dto: CreatePaymentIntentDto = { paymentMethod: 'PAYOS' };

describe('PaymentIntentsService', () => {
  it('creates a pending intent using the order amount and currency', async () => {
    const { service, provider, query } = makeService();

    await expect(
      service.createIntent('user-1', 'order-1', 'request-1', dto),
    ).resolves.toMatchObject({
      provider: 'mock',
      providerReference: 'mock_payment_1',
      status: 'PENDING',
      amount: '150000',
      currencyCode: 'VND',
      maskedMetadata: { maskedAccount: '****' },
    });
    expect(provider.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        amount: '150000',
        currencyCode: 'VND',
        paymentMethod: 'PAYOS',
      }),
    );
    expect(
      query.mock.calls.some(([sql]) => sql.includes('payment_status =')),
    ).toBe(false);
  });

  it('rejects an expired unpaid order with a specific expiry code', async () => {
    const { service, provider } = makeService();
    const expiredOrder = {
      ...order,
      is_payment_expired: true,
    };
    const query = vi.fn(async (sql: string, parameters: unknown[] = []) => {
      if (sql.includes('FROM commerce.orders')) return [expiredOrder];
      if (
        sql.includes('FROM commerce.payments') &&
        sql.includes('idempotency_scope')
      ) {
        return [];
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const db = {
      transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
        callback({ query } as unknown as EntityManager),
    } as unknown as DataSource;
    const expiredService = new PaymentIntentsService(db, provider);

    await expect(
      expiredService.createIntent('user-1', 'order-1', 'expired-1', dto),
    ).rejects.toMatchObject({
      response: {
        code: 'ORDER_PAYMENT_EXPIRED',
      },
    });
    expect(provider.createIntent).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO commerce.payments'),
      expect.anything(),
    );
  });

  it('recovers a pending PayOS attempt without a checkout URL', async () => {
    const { provider } = makeService();
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM commerce.orders')) return [{ ...order }];
      if (
        sql.includes('FROM commerce.payments') &&
        sql.includes('idempotency_scope')
      ) {
        return [];
      }
      if (sql.includes("status IN ('PENDING', 'AUTHORIZED')")) {
        return [
          {
            id: 'pay-missing-url',
            order_id: 'order-1',
            provider: 'PAYOS',
            provider_payment_id: null,
            attempt_number: 1,
            status: 'PENDING',
            currency_code: 'VND',
            amount: '150000',
            payment_method: 'PAYOS',
            failure_code: null,
            provider_metadata: {},
          },
        ];
      }
      if (sql.includes('UPDATE commerce.payments')) {
        return [
          {
            id: 'pay-missing-url',
            order_id: 'order-1',
            provider: 'PAYOS',
            provider_payment_id: 'payos-recovered',
            attempt_number: 1,
            status: 'PENDING',
            currency_code: 'VND',
            amount: '150000',
            payment_method: 'PAYOS',
            failure_code: null,
            provider_metadata: {
              paymentUrl: 'https://payos.example/recovered',
            },
          },
        ];
      }
      if (
        sql.includes('UPDATE commerce.payment_reconciliations') ||
        sql.includes('INSERT INTO commerce.outbox_events')
      ) {
        return [];
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const db = {
      transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
        callback({ query } as unknown as EntityManager),
    } as unknown as DataSource;
    const service = new PaymentIntentsService(db, provider);
    provider.createIntent = vi.fn(async () => ({
      providerReference: 'payos-recovered',
      status: 'PENDING' as const,
      maskedMetadata: {
        paymentUrl: 'https://payos.example/recovered',
      },
    }));

    await expect(
      service.createIntent('user-1', 'order-1', 'recover-url-1', dto),
    ).resolves.toMatchObject({
      providerReference: 'payos-recovered',
      maskedMetadata: {
        paymentUrl: 'https://payos.example/recovered',
      },
    });
    expect(provider.createIntent).toHaveBeenCalledTimes(1);
  });

  it.each(['PENDING', 'AUTHORIZED'] as const)(
    'reuses an existing %s payment attempt',
    async (status) => {
      const { provider } = makeService();
      const query = vi.fn(async (sql: string) => {
        if (sql.includes('FROM commerce.orders')) return [{ ...order }];
        if (
          sql.includes('FROM commerce.payments') &&
          sql.includes('idempotency_scope')
        ) {
          return [];
        }
        if (sql.includes("status IN ('PENDING', 'AUTHORIZED')")) {
          return [
            {
              id: 'pay-existing',
              order_id: 'order-1',
              provider: 'PAYOS',
              provider_payment_id: 'payos-123',
              attempt_number: 1,
              status,
              currency_code: 'VND',
              amount: '150000',
              payment_method: 'PAYOS',
              failure_code: null,
              provider_metadata: {
                paymentUrl: 'https://payos.example/existing',
              },
            },
          ];
        }
        throw new Error(`Unexpected query: ${sql}`);
      });
      const db = {
        transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
          callback({ query } as unknown as EntityManager),
      } as unknown as DataSource;
      const service = new PaymentIntentsService(db, provider);

      await expect(
        service.createIntent('user-1', 'order-1', `reuse-${status}`, dto),
      ).resolves.toMatchObject({
        paymentId: 'pay-existing',
        status,
        providerReference: 'payos-123',
        maskedMetadata: {
          paymentUrl: 'https://payos.example/existing',
        },
      });
      expect(provider.createIntent).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO commerce.payments'),
        expect.anything(),
      );
    },
  );

  it('stores a definitive provider failure without marking the order paid', async () => {
    const { service, query } = makeService({
      status: 'FAILED',
      failureCode: 'CARD_DECLINED',
    });

    await expect(
      service.createIntent('user-1', 'order-1', 'request-1', dto),
    ).resolves.toMatchObject({
      status: 'FAILED',
      failureCode: 'CARD_DECLINED',
    });
    expect(
      query.mock.calls.some(([sql]) => sql.includes('SET payment_status')),
    ).toBe(false);
  });

  it.each([
    'PAYMENT_PROVIDER_TIMEOUT',
    'PAYMENT_PROVIDER_UNAVAILABLE',
  ] as const)(
    'keeps an uncertain provider result pending on %s',
    async (code) => {
      const { service } = makeService(new PaymentProviderError(code));

      await expect(
        service.createIntent('user-1', 'order-1', 'request-1', dto),
      ).resolves.toMatchObject({
        status: 'PENDING',
        failureCode: code,
        retryable: true,
      });
    },
  );

  it('replays the same payment intent idempotently', async () => {
    const { service, provider } = makeService();
    const first = await service.createIntent(
      'user-1',
      'order-1',
      'request-1',
      dto,
    );
    const replay = await service.createIntent(
      'user-1',
      'order-1',
      'request-1',
      dto,
    );

    expect(replay).toEqual(first);
    expect(provider.createIntent).toHaveBeenCalledTimes(1);
  });

  it('accepts only PayOS as online payment method', async () => {
    const { service } = makeService();

    await expect(
      service.createIntent('user-1', 'order-1', 'request-1', {
        paymentMethod: 'CARD' as never,
      }),
    ).rejects.toMatchObject({
      response: { code: 'PAYMENT_METHOD_NOT_SUPPORTED' },
    });
  });

  it('preserves the provider QR payload in the payment intent response', async () => {
    const { service } = makeService({
      providerReference: 'payos-order-code',
      status: 'PENDING',
      maskedMetadata: {
        paymentUrl: 'https://payos.example/checkout',
        qrCode: '000201-payos-qr',
      },
    });

    await expect(
      service.createIntent('user-1', 'order-1', 'request-qr', dto),
    ).resolves.toMatchObject({
      providerReference: 'payos-order-code',
      maskedMetadata: {
        paymentUrl: 'https://payos.example/checkout',
        qrCode: '000201-payos-qr',
      },
    });
  });

  it('retries the provider with the stable payment id after a timeout', async () => {
    const { service, provider } = makeService(
      new PaymentProviderError('PAYMENT_PROVIDER_TIMEOUT'),
    );
    await service.createIntent('user-1', 'order-1', 'request-1', dto);
    provider.createIntent.mockResolvedValue({
      providerReference: 'mock_payment_recovered',
      status: 'PENDING',
    });

    const recovered = await service.createIntent(
      'user-1',
      'order-1',
      'request-1',
      dto,
    );
    expect(recovered).toMatchObject({
      status: 'PENDING',
      providerReference: 'mock_payment_recovered',
      retryable: false,
    });
    expect(provider.createIntent).toHaveBeenCalledTimes(2);
    expect(provider.createIntent.mock.calls[0][0].paymentId).toBe(
      provider.createIntent.mock.calls[1][0].paymentId,
    );
  });

  it('handles TypeORM [rows, affectedCount] tuple results from UPDATE RETURNING', async () => {
    let payment: Record<string, unknown> | undefined;
    const query = vi.fn(async (sql: string, parameters: unknown[] = []) => {
      if (sql.includes('FROM commerce.orders')) return [{ ...order }];
      if (
        sql.includes('FROM commerce.payments') &&
        sql.includes('idempotency_scope')
      ) {
        return payment ? [{ ...payment }] : [];
      }
      if (sql.includes('MAX(attempt_number)')) return [{ next_attempt: 1 }];
      if (sql.includes("status IN ('PENDING', 'AUTHORIZED')")) return [];
      if (sql.includes('INSERT INTO commerce.payments')) {
        payment = {
          id: parameters[0],
          order_id: parameters[1],
          provider: parameters[2],
          attempt_number: parameters[3],
          status: 'PENDING',
          currency_code: parameters[4],
          amount: parameters[5],
          payment_method: parameters[6],
          failure_code: null,
          provider_payment_id: null,
          provider_metadata: {},
          address_snapshot: {},
          shipping_amount: '0',
        };
        return [{ ...payment }];
      }
      if (sql.includes('UPDATE commerce.payments')) {
        payment = {
          ...payment,
          provider_payment_id: parameters[1],
          status: parameters[2],
          failure_code: parameters[3],
          provider_metadata: JSON.parse(String(parameters[4])),
        };
        return [[{ ...payment }], 1];
      }
      if (sql.includes('UPDATE commerce.payment_reconciliations')) {
        return [[], 0];
      }
      if (sql.includes('INSERT INTO commerce.outbox_events')) {
        throw new Error(
          'Should not insert outbox event when 0 reconciliations resolved',
        );
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const manager = { query } as unknown as EntityManager;
    const db = {
      transaction: <T>(
        callback: (entityManager: EntityManager) => Promise<T>,
      ) => callback(manager),
      query,
    } as unknown as DataSource;
    const provider: PaymentProvider = {
      name: 'payos',
      createIntent: vi.fn(async () => ({
        providerReference: 'order_123',
        status: 'PENDING' as const,
        maskedMetadata: {
          brand: 'PAYOS',
          maskedAccount: '****1234',
          paymentUrl: 'https://pay.payos.vn/checkout/order_123',
        },
      })),
      createRefund: vi.fn(async () => ({
        providerRefundReference: 'r1',
        status: 'PENDING' as const,
      })),
      verifyWebhookSignature: vi.fn(() => false),
      parseWebhook: vi.fn(() => {
        throw new Error('Unused');
      }),
    };
    const service = new PaymentIntentsService(db, provider);

    await expect(
      service.createIntent('user-1', 'order-1', 'tuple-test-1', {
        paymentMethod: 'PAYOS',
      }),
    ).resolves.toMatchObject({
      provider: 'payos',
      providerReference: 'order_123',
      status: 'PENDING',
      maskedMetadata: {
        brand: 'PAYOS',
        maskedAccount: '****1234',
        paymentUrl: 'https://pay.payos.vn/checkout/order_123',
      },
    });
  });

  it('returns order payment status for the owning buyer (including before intent creation)', async () => {
    let latestPayment: Record<string, unknown> | null = null;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM commerce.orders')) {
        return [
          { ...order, payment_deadline: new Date('2026-12-01T00:00:00Z') },
        ];
      }
      if (sql.includes('FROM commerce.payments')) {
        return latestPayment ? [latestPayment] : [];
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const service = new PaymentIntentsService(
      { query } as unknown as DataSource,
      { name: 'mock' } as unknown as PaymentProvider,
    );

    await expect(
      service.getOrderPaymentStatus('user-1', 'order-1'),
    ).resolves.toMatchObject({
      orderId: 'order-1',
      paymentId: null,
      provider: 'mock',
      status: 'UNPAID',
      orderStatus: 'PENDING_PAYMENT',
      paymentStatus: 'UNPAID',
      amount: '150000',
      currencyCode: 'VND',
    });

    latestPayment = {
      id: 'pay-1',
      order_id: 'order-1',
      provider: 'payos',
      provider_payment_id: 'mock_ref_1',
      attempt_number: 1,
      status: 'SUCCEEDED',
      currency_code: 'VND',
      amount: '150000',
      payment_method: 'PAYOS',
      failure_code: null,
      provider_metadata: { maskedAccount: '****' },
      paid_at: '2026-11-12T01:00:00.000Z',
    };

    await expect(
      service.getOrderPaymentStatus('user-1', 'order-1'),
    ).resolves.toMatchObject({
      orderId: 'order-1',
      paymentId: 'pay-1',
      provider: 'payos',
      providerReference: 'mock_ref_1',
      paymentMethod: 'PAYOS',
      status: 'SUCCEEDED',
      orderStatus: 'PENDING_PAYMENT',
    });

    await expect(
      service.getOrderPaymentStatus('other-user', 'order-1'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('reconciles a paid PayOS link without failing local polling when provider fails', async () => {
    const payment = {
      id: 'payos-payment',
      order_id: 'order-1',
      provider: 'payos',
      provider_payment_id: '12345',
      attempt_number: 1,
      status: 'PENDING',
      currency_code: 'VND',
      amount: '150000',
      payment_method: 'PAYOS',
      failure_code: null,
      provider_metadata: {},
      paid_at: null,
    };
    const provider = {
      name: 'payos',
      getPaymentLink: vi.fn(async () => ({
        orderCode: 12345,
        status: 'PAID' as const,
        amount: 150000,
        amountPaid: 150000,
        amountRemaining: 0,
        createdAt: '2026-11-20T15:00:00.000Z',
      })),
      createIntent: vi.fn(),
      createRefund: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhook: vi.fn(),
    } as unknown as PaymentProvider;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM commerce.orders')) {
        return [{ ...order, payment_deadline: null }];
      }
      if (sql.includes('FROM commerce.payments')) return [payment];
      throw new Error(`Unexpected query: ${sql}`);
    });
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT p.id')) {
        return [
          {
            id: payment.id,
            order_id: payment.order_id,
            provider: payment.provider,
            provider_payment_id: payment.provider_payment_id,
            status: payment.status,
            amount: payment.amount,
            currency_code: payment.currency_code,
            payment_method: payment.payment_method,
            attempt_number: payment.attempt_number,
            paid_at: payment.paid_at,
            order_status: 'PENDING_PAYMENT',
            order_payment_status: 'UNPAID',
            order_currency_code: 'VND',
            total_amount: '150000',
            checkout_session_id: null,
            buyer_user_id: 'user-1',
            address_snapshot: null,
            shipping_amount: '0',
          },
        ];
      }
      if (sql.includes('FROM commerce.order_items')) return [];
      return [];
    });
    const db = {
      query,
      transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
        callback({ query: managerQuery } as unknown as EntityManager),
    } as unknown as DataSource;
    const service = new PaymentIntentsService(db, provider);

    await expect(
      service.getOrderPaymentStatus('user-1', 'order-1'),
    ).resolves.toMatchObject({
      status: 'PENDING',
      paymentStatus: 'UNPAID',
    });
    expect(provider.getPaymentLink).toHaveBeenCalledWith(12345);

    provider.getPaymentLink = vi.fn(async () => {
      throw new Error('PayOS unavailable');
    });
    await expect(
      service.getOrderPaymentStatus('user-1', 'order-1'),
    ).resolves.toMatchObject({
      status: 'PENDING',
      paymentStatus: 'UNPAID',
    });
  });

  it('completes a mock payment with SUCCEEDED atomically and replays idempotently', async () => {
    const state = {
      paymentStatus: 'PENDING' as 'PENDING' | 'SUCCEEDED' | 'FAILED',
      failureCode: null as string | null,
      orderStatus: 'PENDING_PAYMENT',
      orderPaymentStatus: 'UNPAID',
      provider: 'mock',
    };
    const outboxEvents: string[] = [];
    const managerQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM commerce.order_items')) return [];
      if (sql.includes('FROM commerce.payments p')) {
        return [
          {
            id: 'pay-1',
            order_id: 'order-1',
            provider: state.provider,
            provider_payment_id: 'mock_ref_1',
            attempt_number: 1,
            status: state.paymentStatus,
            currency_code: 'VND',
            amount: '150000',
            payment_method: 'MOCK',
            failure_code: state.failureCode,
            paid_at:
              state.paymentStatus === 'SUCCEEDED'
                ? '2026-11-12T01:00:00Z'
                : null,
            buyer_user_id: 'user-1',
            order_status: state.orderStatus,
            order_payment_status: state.orderPaymentStatus,
            checkout_session_id: 'checkout-1',
          },
        ];
      }
      if (
        sql.includes('UPDATE commerce.payments') &&
        sql.includes("SET status = 'SUCCEEDED'")
      ) {
        state.paymentStatus = 'SUCCEEDED';
        state.failureCode = null;
        return [[{ paid_at: '2026-11-12T01:00:00Z' }], 1];
      }
      if (
        sql.includes('UPDATE commerce.payments') &&
        sql.includes("SET status = 'FAILED'")
      ) {
        state.paymentStatus = 'FAILED';
        state.failureCode = String(params[1]);
        return [];
      }
      if (
        sql.includes('UPDATE commerce.payments') &&
        sql.includes("SET status = 'CANCELLED'")
      ) {
        return [];
      }
      if (
        sql.includes('UPDATE commerce.orders') &&
        sql.includes("SET status = 'PAID'")
      ) {
        state.orderStatus = 'PAID';
        state.orderPaymentStatus = 'PAID';
        return [];
      }
      if (
        sql.includes('UPDATE commerce.orders') &&
        sql.includes("SET payment_status = 'FAILED'")
      ) {
        state.orderPaymentStatus = 'FAILED';
        return [];
      }
      if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
      if (sql.includes('UPDATE commerce.checkout_sessions')) {
        return [[{ inventory_reservation_id: 'res-1' }], 1];
      }
      if (sql.includes('INSERT INTO commerce.order_status_history')) return [];
      if (sql.includes('INSERT INTO commerce.event_outbox')) return [];
      if (sql.includes('INSERT INTO commerce.outbox_events')) {
        outboxEvents.push(sql);
        return [];
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const db = {
      transaction: <T>(cb: (m: EntityManager) => Promise<T>) =>
        cb({ query: managerQuery } as unknown as EntityManager),
    } as unknown as DataSource;
    const service = new PaymentIntentsService(db, {
      name: 'mock',
    } as unknown as PaymentProvider);

    const completed = await service.completeMockPayment('user-1', 'pay-1', {
      status: 'SUCCEEDED',
    });
    expect(completed).toMatchObject({
      paymentId: 'pay-1',
      orderId: 'order-1',
      provider: 'mock',
      status: 'SUCCEEDED',
      orderStatus: 'PAID',
      paymentStatus: 'PAID',
      applied: true,
      duplicate: false,
    });
    expect(outboxEvents).toHaveLength(2);

    const replay = await service.completeMockPayment('user-1', 'pay-1', {
      status: 'SUCCEEDED',
    });
    expect(replay).toMatchObject({
      status: 'SUCCEEDED',
      orderStatus: 'PAID',
      applied: false,
      duplicate: true,
    });

    await expect(
      service.completeMockPayment('user-1', 'pay-1', { status: 'FAILED' }),
    ).rejects.toMatchObject({ response: { code: 'PAYMENT_STATE_CONFLICT' } });
  });

  it('transitions a mock payment to FAILED while keeping the order retryable', async () => {
    const state = {
      paymentStatus: 'PENDING' as 'PENDING' | 'FAILED',
      failureCode: null as string | null,
      orderStatus: 'PENDING_PAYMENT',
      orderPaymentStatus: 'UNPAID',
    };
    const queries: string[] = [];
    const managerQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
      queries.push(sql);
      if (sql.includes('FROM commerce.payments p')) {
        return [
          {
            id: 'pay-1',
            order_id: 'order-1',
            provider: 'mock',
            provider_payment_id: 'mock_ref_1',
            attempt_number: 1,
            status: state.paymentStatus,
            currency_code: 'VND',
            amount: '150000',
            payment_method: 'MOCK',
            failure_code: state.failureCode,
            paid_at: null,
            buyer_user_id: 'user-1',
            order_status: state.orderStatus,
            order_payment_status: state.orderPaymentStatus,
            checkout_session_id: 'checkout-1',
          },
        ];
      }
      if (
        sql.includes('UPDATE commerce.payments') &&
        sql.includes("SET status = 'FAILED'")
      ) {
        state.paymentStatus = 'FAILED';
        state.failureCode = String(params[1]);
        return [];
      }
      if (
        sql.includes('UPDATE commerce.orders') &&
        sql.includes("SET payment_status = 'FAILED'")
      ) {
        state.orderPaymentStatus = 'FAILED';
        return [];
      }
      if (sql.includes('INSERT INTO commerce.event_outbox')) return [];
      if (sql.includes('INSERT INTO commerce.outbox_events')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    });
    const db = {
      transaction: <T>(cb: (m: EntityManager) => Promise<T>) =>
        cb({ query: managerQuery } as unknown as EntityManager),
    } as unknown as DataSource;
    const service = new PaymentIntentsService(db, {
      name: 'mock',
    } as unknown as PaymentProvider);

    const failed = await service.completeMockPayment('user-1', 'pay-1', {
      status: 'FAILED',
      failureCode: 'MOCK_DECLINED',
    });
    expect(failed).toMatchObject({
      paymentId: 'pay-1',
      orderId: 'order-1',
      status: 'FAILED',
      orderStatus: 'PENDING_PAYMENT',
      paymentStatus: 'FAILED',
      failureCode: 'MOCK_DECLINED',
      applied: true,
      duplicate: false,
    });
    expect(
      queries.some((sql) => sql.includes('UPDATE commerce.checkout_sessions')),
    ).toBe(false);
  });

  it('rejects mock payment completion when active provider is not mock', async () => {
    const db = {
      transaction: <T>(cb: (m: EntityManager) => Promise<T>) =>
        cb({
          query: vi.fn(async () => [
            {
              id: 'pay-1',
              order_id: 'order-1',
              provider: 'vnpay',
              provider_payment_id: 'vnp_1',
              attempt_number: 1,
              status: 'PENDING',
              currency_code: 'VND',
              amount: '150000',
              payment_method: 'VNPAY',
              failure_code: null,
              paid_at: null,
              buyer_user_id: 'user-1',
              order_status: 'PENDING_PAYMENT',
              order_payment_status: 'UNPAID',
              checkout_session_id: 'checkout-1',
            },
          ]),
        } as unknown as EntityManager),
    } as unknown as DataSource;
    const service = new PaymentIntentsService(db, {
      name: 'vnpay',
    } as unknown as PaymentProvider);

    await expect(
      service.completeMockPayment('user-1', 'pay-1', { status: 'SUCCEEDED' }),
    ).rejects.toMatchObject({
      response: { code: 'MOCK_PAYMENT_NOT_SUPPORTED' },
    });
  });
});
