import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { createHmac } from 'node:crypto';
import { vi } from 'vitest';
import { MockPaymentProvider } from './mock-payment.provider.js';
import { VnpayPaymentProvider } from './vnpay-payment.provider.js';
import { PaymentWebhookService } from './payment-webhook.service.js';

const initialOrder = {
  id: '11111111-1111-4111-8111-111111111111',
  status: 'PENDING_PAYMENT',
  paymentStatus: 'UNPAID',
  totalAmount: '150000',
  currencyCode: 'VND',
  checkoutSessionId: 'checkout-1',
};
const initialPayment = {
  paymentId: 'payment-1',
  provider: 'mock',
  paymentReference: 'mock_payment_1',
  orderId: '11111111-1111-4111-8111-111111111111',
  amount: '150000',
  currencyCode: 'VND',
  paymentStatus: 'PENDING',
};

function makeEvent(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    eventId: 'event-1',
    kind: 'PAYMENT',
    eventType: 'payment.succeeded',
    paymentReference: 'mock_payment_1',
    orderId: '11111111-1111-4111-8111-111111111111',
    amount: '150000',
    currencyCode: 'VND',
    status: 'SUCCEEDED',
    ...overrides,
  };
}

function makeService(
  options: {
    duplicate?: boolean;
    order?: typeof initialOrder;
    payment?: typeof initialPayment;
    refundAmount?: string;
    refundStatus?: 'PENDING' | 'SUCCEEDED' | 'FAILED';
    walletTopUp?: {
      id: string;
      user_id: string;
      amount: string;
      currency_code: string;
      status: 'PENDING' | 'PAID' | 'FAILED';
    };
    providerName?: string;
  } = {},
) {
  const seenEvents = new Set<string>();
  const queries: string[] = [];
  const state = {
    order: { ...(options.order ?? initialOrder) },
    payment: { ...(options.payment ?? initialPayment) },
    refund: {
      id: 'refund-1',
      status: options.refundStatus ?? 'PENDING',
      amount: options.refundAmount ?? '50000',
      currencyCode: 'VND',
      reasonCode: 'CUSTOMER_REQUEST',
      paymentId: 'payment-1',
    },
    outboxCount: 0,
    historyCount: 0,
  };
  const managerQuery = vi.fn(
    async (sql: string, parameters: unknown[] = []) => {
      queries.push(sql);
      if (sql.includes('INSERT INTO commerce.provider_events')) {
        const eventId = String(parameters[2]);
        if (options.duplicate || seenEvents.has(eventId)) return [];
        seenEvents.add(eventId);
        return [{ id: 'provider-event-1' }];
      }
      if (sql.includes('FROM commerce.wallet_top_up_intents'))
        return options.walletTopUp ? [options.walletTopUp] : [];
      if (sql.includes('INSERT INTO commerce.payment_reconciliations'))
        return [];
      if (sql.includes('UPDATE commerce.payment_reconciliations')) return [];
      if (sql.includes('SELECT o.buyer_user_id, p.payment_method')) {
        return [{ buyer_user_id: 'buyer-1', payment_method: 'CARD' }];
      }
      if (sql.includes('FROM commerce.orders')) return [{ ...state.order }];
      if (sql.includes('FROM commerce.order_items')) return [];
      if (
        sql.includes('SELECT order_id') &&
        sql.includes('FROM commerce.payments')
      ) {
        return [{ order_id: state.payment.orderId }];
      }
      if (sql.includes('FROM commerce.payments')) return [{ ...state.payment }];
      if (sql.includes('SUM(amount)')) {
        return [
          {
            refunded_amount:
              state.refund.status === 'SUCCEEDED' ? state.refund.amount : '0',
          },
        ];
      }
      if (sql.includes('FROM commerce.refunds')) return [{ ...state.refund }];
      if (sql.includes('UPDATE commerce.refunds')) {
        state.refund.status = sql.includes("SET status = 'SUCCEEDED'")
          ? 'SUCCEEDED'
          : 'FAILED';
        return [];
      }
      if (
        sql.includes('UPDATE commerce.payments') &&
        sql.includes('SET status = $2')
      ) {
        state.payment.paymentStatus = String(parameters[1]);
        return [];
      }
      if (
        sql.includes('UPDATE commerce.orders') &&
        sql.includes('SET status = $2')
      ) {
        state.order.status = String(parameters[1]);
        state.order.paymentStatus = String(parameters[2]);
        return [];
      }
      if (sql.includes("SET status = 'SUCCEEDED'")) {
        state.payment.paymentStatus = 'SUCCEEDED';
        return [];
      }
      if (sql.includes("SET status = 'FAILED'")) {
        state.payment.paymentStatus = 'FAILED';
        return [];
      }
      if (sql.includes('UPDATE commerce.checkout_sessions')) {
        return [
          {
            inventory_reservation_id: 'reservation-1',
            inventory_reservation_status: 'RESERVED',
          },
        ];
      }
      if (sql.includes('DELETE FROM commerce.cart_items')) return [];
      if (sql.includes('UPDATE commerce.wallet_top_up_intents')) return [];
      if (sql.includes('UPDATE commerce.wallet_accounts')) return [];
      if (sql.includes('INSERT INTO commerce.wallet_ledger')) return [];
      if (sql.includes("SET status = 'CANCELLED'")) return [];
      if (sql.includes("SET status = 'PAID'")) {
        state.order.status = 'PAID';
        state.order.paymentStatus = 'PAID';
        return [];
      }
      if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
      if (sql.includes("SET payment_status = 'FAILED'")) {
        state.order.paymentStatus = 'FAILED';
        return [];
      }
      if (sql.includes('INSERT INTO commerce.order_status_history')) {
        state.historyCount += 1;
        return [];
      }
      if (sql.includes('INSERT INTO commerce.outbox_events')) {
        state.outboxCount += 1;
        return [];
      }
      if (sql.includes('INSERT INTO commerce.event_outbox')) return [];
      if (sql.includes('UPDATE commerce.provider_events')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    },
  );
  let transactionQueue = Promise.resolve();
  const db = {
    query: managerQuery,
    transaction: <T>(callback: (manager: EntityManager) => Promise<T>) => {
      const result = transactionQueue.then(() =>
        callback({ query: managerQuery } as unknown as EntityManager),
      );
      transactionQueue = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  } as unknown as DataSource;
  const provider = new MockPaymentProvider();
  if (options.providerName) {
    Object.defineProperty(provider, 'name', { value: options.providerName });
  }
  return {
    service: new PaymentWebhookService(db, provider),
    provider,
    managerQuery,
    queries,
    state,
  };
}

describe('PaymentWebhookService', () => {
  it('verifies the HMAC against exact raw bytes and rejects forged or stale signatures', () => {
    const provider = new MockPaymentProvider();
    const secret = 'test-only-webhook-secret';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = Buffer.from(JSON.stringify(makeEvent()));
    const signature = `sha256=${createHmac('sha256', secret)
      .update(timestamp)
      .update('.')
      .update(rawBody)
      .digest('hex')}`;

    expect(
      provider.verifyWebhookSignature(rawBody, signature, timestamp, secret),
    ).toBe(true);
    expect(
      provider.verifyWebhookSignature(
        Buffer.from(`${rawBody.toString()} `),
        signature,
        timestamp,
        secret,
      ),
    ).toBe(false);
    expect(
      provider.verifyWebhookSignature(
        rawBody,
        signature,
        String(Number(timestamp) - 600),
        secret,
      ),
    ).toBe(false);
  });

  it('applies a verified success atomically and emits status history and outbox', async () => {
    const { service, state, queries } = makeService();

    await expect(
      service.process('mock', Buffer.from(JSON.stringify(makeEvent()))),
    ).resolves.toMatchObject({
      received: true,
      duplicate: false,
      applied: true,
      paymentId: 'payment-1',
      status: 'SUCCEEDED',
    });

    expect(state.payment.paymentStatus).toBe('SUCCEEDED');
    expect(state.order).toMatchObject({
      status: 'PAID',
      paymentStatus: 'PAID',
    });
    expect(
      queries.some(
        (sql) =>
          sql.includes('DELETE FROM commerce.cart_items') &&
          sql.includes('selectedCartItemIds'),
      ),
    ).toBe(true);
    expect(state.historyCount).toBe(1);
    expect(state.outboxCount).toBe(2);
    expect(
      queries.findIndex((sql) => sql.includes('FROM commerce.orders')),
    ).toBeLessThan(
      queries.findIndex((sql) => sql.includes('FROM commerce.payments')),
    );
  });

  it('matches PayOS payments saved with uppercase provider names', async () => {
    const { service, state, queries } = makeService({
      providerName: 'payos',
      payment: { ...initialPayment, provider: 'PAYOS' },
    });

    await expect(
      service.process('payos', Buffer.from(JSON.stringify(makeEvent()))),
    ).resolves.toMatchObject({
      received: true,
      applied: true,
      paymentId: 'payment-1',
    });

    expect(state.order.status).toBe('PAID');
    expect(
      queries.some(
        (sql) =>
          sql.includes('LOWER(provider) = $1') &&
          sql.includes('provider_payment_id = $2'),
      ),
    ).toBe(true);
  });

  it('credits a wallet top-up once after a successful verified payment event', async () => {
    const topUpId = '33333333-3333-4333-8333-333333333333';
    const { service, queries } = makeService({
      walletTopUp: {
        id: topUpId,
        user_id: '44444444-4444-4444-8444-444444444444',
        amount: '150000',
        currency_code: 'VND',
        status: 'PENDING',
      },
    });

    await expect(
      service.process(
        'mock',
        Buffer.from(
          JSON.stringify(
            makeEvent({
              eventId: 'wallet-top-up-event',
              paymentReference: 'wallet-payment-ref',
              orderId: topUpId,
            }),
          ),
        ),
      ),
    ).resolves.toMatchObject({
      received: true,
      duplicate: false,
      applied: true,
      topUpIntentId: topUpId,
      status: 'SUCCEEDED',
    });
    expect(
      queries.some((sql) => sql.includes('UPDATE commerce.wallet_accounts')),
    ).toBe(true);
    expect(
      queries.some((sql) => sql.includes('INSERT INTO commerce.wallet_ledger')),
    ).toBe(true);
    expect(queries.some((sql) => sql.includes('FROM commerce.orders'))).toBe(
      false,
    );
  });

  it('acknowledges duplicate provider events without applying them twice', async () => {
    const { service, state } = makeService();
    const body = Buffer.from(JSON.stringify(makeEvent()));

    await service.process('mock', body);
    await expect(service.process('mock', body)).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(state.payment.paymentStatus).toBe('SUCCEEDED');
    expect(state.outboxCount).toBe(2);
  });

  it.each([{ amount: '150001' }, { currencyCode: 'USD' }])(
    'queues amount or currency mismatches for reconciliation',
    async (override) => {
      const { service, state } = makeService();

      await expect(
        service.process(
          'mock',
          Buffer.from(JSON.stringify(makeEvent(override))),
        ),
      ).resolves.toMatchObject({
        received: true,
        applied: false,
        reconciliationRequired: true,
        reasonCode: 'PAYMENT_WEBHOOK_AMOUNT_CURRENCY_MISMATCH',
      });
      expect(state.payment.paymentStatus).toBe('PENDING');
      expect(state.order.status).toBe('PENDING_PAYMENT');
      expect(state.outboxCount).toBe(1);
    },
  );

  it('rejects an event with unexpected fields instead of persisting provider payload', () => {
    const provider = new MockPaymentProvider();
    const rawBody = Buffer.from(
      JSON.stringify(makeEvent({ cardNumber: '4111111111111111' })),
    );

    try {
      provider.parseWebhook(rawBody);
      throw new Error('Expected invalid webhook payload to be rejected.');
    } catch (error) {
      expect(error).toMatchObject({
        response: { code: 'PAYMENT_WEBHOOK_INVALID' },
      });
    }
  });

  it('does not downgrade a paid order when a failure event arrives later', async () => {
    const { service, state } = makeService({
      order: {
        ...initialOrder,
        status: 'PAID',
        paymentStatus: 'PAID',
      },
      payment: { ...initialPayment, paymentStatus: 'SUCCEEDED' },
    });
    const failedEvent = makeEvent({
      eventId: 'event-2',
      eventType: 'payment.failed',
      status: 'FAILED',
      failureCode: 'DECLINED',
    });

    await expect(
      service.process('mock', Buffer.from(JSON.stringify(failedEvent))),
    ).resolves.toMatchObject({ received: true, applied: false });
    expect(state.payment.paymentStatus).toBe('SUCCEEDED');
    expect(state.order.paymentStatus).toBe('PAID');
    expect(state.outboxCount).toBe(0);
  });

  it('fails payment, keeps order unpaid, and releases reservation', async () => {
    const { service, state, queries } = makeService();
    const failedEvent = makeEvent({
      eventId: 'event-failed',
      eventType: 'payment.failed',
      status: 'FAILED',
      failureCode: 'DECLINED',
    });

    await expect(
      service.process('mock', Buffer.from(JSON.stringify(failedEvent))),
    ).resolves.toMatchObject({
      received: true,
      applied: true,
      status: 'FAILED',
    });

    expect(state.payment.paymentStatus).toBe('FAILED');
    expect(state.order.status).toBe('PENDING_PAYMENT');
    expect(state.order.paymentStatus).toBe('FAILED');
    expect(
      queries.some((sql) => sql.includes("'InventoryReleaseRequested'")),
    ).toBe(true);
    expect(
      queries.some((sql) => sql.includes("'InventoryCommitRequested'")),
    ).toBe(false);
  });

  it('does not revive a failed payment after a late success event', async () => {
    const { service, state } = makeService({
      payment: { ...initialPayment, paymentStatus: 'FAILED' },
    });

    await expect(
      service.process(
        'mock',
        Buffer.from(JSON.stringify(makeEvent({ eventId: 'late-success' }))),
      ),
    ).resolves.toMatchObject({
      received: true,
      applied: false,
      reconciliationRequired: true,
      reasonCode: 'PAYMENT_SUCCEEDED_AFTER_FAILURE',
    });

    expect(state.payment.paymentStatus).toBe('FAILED');
    expect(state.order.status).toBe('PENDING_PAYMENT');
    expect(state.order.paymentStatus).toBe('UNPAID');
  });

  it('does not downgrade a paid payment when an older pending event arrives', async () => {
    const { service, state } = makeService({
      order: {
        ...initialOrder,
        status: 'PAID',
        paymentStatus: 'PAID',
      },
      payment: { ...initialPayment, paymentStatus: 'SUCCEEDED' },
    });
    const pendingEvent = makeEvent({
      eventId: 'event-pending',
      eventType: 'payment.pending',
      status: 'PENDING',
    });

    await expect(
      service.process('mock', Buffer.from(JSON.stringify(pendingEvent))),
    ).resolves.toMatchObject({ received: true, applied: false });
    expect(state.payment.paymentStatus).toBe('SUCCEEDED');
    expect(state.order.paymentStatus).toBe('PAID');
  });

  it('queues a second successful capture for reconciliation after the order is paid', async () => {
    const { service, state } = makeService({
      order: {
        ...initialOrder,
        status: 'PAID',
        paymentStatus: 'PAID',
      },
    });

    await expect(
      service.process(
        'mock',
        Buffer.from(JSON.stringify(makeEvent({ eventId: 'second-capture' }))),
      ),
    ).resolves.toMatchObject({
      received: true,
      applied: false,
      reconciliationRequired: true,
      reasonCode: 'PAYMENT_SUCCEEDED_AFTER_ORDER_PAYMENT',
    });
    expect(state.payment.paymentStatus).toBe('PENDING');
    expect(state.outboxCount).toBe(1);
  });

  it('serializes concurrent callbacks so a late failure cannot overwrite success', async () => {
    const { service, state } = makeService();
    const success = makeEvent({ eventId: 'event-success' });
    const failure = makeEvent({
      eventId: 'event-failure',
      eventType: 'payment.failed',
      status: 'FAILED',
      failureCode: 'DECLINED',
    });

    const results = await Promise.all([
      service.process('mock', Buffer.from(JSON.stringify(success))),
      service.process('mock', Buffer.from(JSON.stringify(failure))),
    ]);
    expect(results.map((result) => result.applied)).toEqual([true, false]);
    expect(state.payment.paymentStatus).toBe('SUCCEEDED');
    expect(state.order.paymentStatus).toBe('PAID');
    expect(state.outboxCount).toBe(2);
  });

  it('applies partial refunds without claiming that the full order was refunded', async () => {
    const { service, state } = makeService({
      order: { ...initialOrder, status: 'PAID', paymentStatus: 'PAID' },
      payment: { ...initialPayment, paymentStatus: 'SUCCEEDED' },
      refundAmount: '50000',
    });
    const refundEvent = makeEvent({
      eventId: 'refund-event-1',
      kind: 'REFUND',
      eventType: 'refund.succeeded',
      refundReference: 'mock_refund_1',
      status: 'SUCCEEDED',
      amount: '50000',
    });

    await expect(
      service.process('mock', Buffer.from(JSON.stringify(refundEvent))),
    ).resolves.toMatchObject({
      received: true,
      applied: true,
      refundId: 'refund-1',
    });
    expect(state.payment.paymentStatus).toBe('PARTIALLY_REFUNDED');
    expect(state.order).toMatchObject({
      status: 'PAID',
      paymentStatus: 'PARTIALLY_REFUNDED',
    });
  });

  it('queues a refund callback that conflicts with its stored terminal status', async () => {
    const { service, state } = makeService({
      order: { ...initialOrder, status: 'PAID', paymentStatus: 'PAID' },
      payment: { ...initialPayment, paymentStatus: 'SUCCEEDED' },
      refundStatus: 'SUCCEEDED',
    });
    const refundEvent = makeEvent({
      eventId: 'refund-conflict',
      kind: 'REFUND',
      eventType: 'refund.failed',
      refundReference: 'mock_refund_1',
      status: 'FAILED',
      failureCode: 'PROVIDER_DECLINED',
      amount: '50000',
    });

    await expect(
      service.process('mock', Buffer.from(JSON.stringify(refundEvent))),
    ).resolves.toMatchObject({
      received: true,
      applied: false,
      reconciliationRequired: true,
      reasonCode: 'REFUND_TERMINAL_STATUS_CONFLICT',
    });
    expect(state.payment.paymentStatus).toBe('SUCCEEDED');
    expect(state.outboxCount).toBe(1);
  });

  it('finalizes cancellation and queues reservation release after a full refund', async () => {
    const { service, state, queries } = makeService({
      order: {
        ...initialOrder,
        status: 'CANCELLATION_PENDING',
        paymentStatus: 'PAID',
      },
      payment: { ...initialPayment, paymentStatus: 'SUCCEEDED' },
      refundAmount: '150000',
    });
    const refundEvent = makeEvent({
      eventId: 'refund-event-2',
      kind: 'REFUND',
      eventType: 'refund.succeeded',
      refundReference: 'mock_refund_1',
      status: 'SUCCEEDED',
      amount: '150000',
    });

    await service.process('mock', Buffer.from(JSON.stringify(refundEvent)));

    expect(state.payment.paymentStatus).toBe('REFUNDED');
    expect(state.order).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
    });
    expect(queries).toContainEqual(
      expect.stringContaining('InventoryReleaseRequested'),
    );
    expect(state.outboxCount).toBeGreaterThanOrEqual(2);
  });

  it('verifies VNPay return callback, resolves orderId from txnRef, and marks order PAID', async () => {
    const hashSecret = 'XNBCJFAKAZQSGTARRLGCHVZWCIOIGSHN';
    const vnpay = new VnpayPaymentProvider({
      get: (key: string) => {
        if (key === 'VNPAY_TMN_CODE') return 'CGXZLS0Z';
        if (key === 'VNPAY_HASH_SECRET') return hashSecret;
        return undefined;
      },
    } as unknown as ConfigService);
    const seenEvents = new Set<string>();
    const orderState = { ...initialOrder };
    const paymentState = {
      ...initialPayment,
      provider: 'vnpay',
      paymentReference: '11111111_1794214000000',
    };
    const query = vi.fn(async (sql: string, parameters: unknown[] = []) => {
      if (
        sql.includes('FROM commerce.payments') &&
        sql.includes('provider_payment_id = $2') &&
        !sql.includes('order_id = $3')
      ) {
        return [
          {
            paymentId: paymentState.paymentId,
            orderId: paymentState.orderId,
          },
        ];
      }
      if (sql.includes('INSERT INTO commerce.provider_events')) {
        const eventId = String(parameters[2]);
        if (seenEvents.has(eventId)) return [];
        seenEvents.add(eventId);
        return [{ id: 'evt-1' }];
      }
      if (sql.includes('FROM commerce.orders')) {
        return [
          {
            ...orderState,
            addressSnapshot: {},
            shippingFee: '0',
          },
        ];
      }
      if (sql.includes('FROM commerce.order_items')) return [];
      if (sql.includes('FROM commerce.payments')) return [{ ...paymentState }];
      if (sql.includes('UPDATE commerce.payments')) {
        if (sql.includes("SET status = 'SUCCEEDED'")) {
          paymentState.paymentStatus = 'SUCCEEDED';
        }
        return [[], 1];
      }
      if (sql.includes('UPDATE commerce.orders')) {
        orderState.status = 'PAID';
        orderState.paymentStatus = 'PAID';
        return [[], 1];
      }
      if (sql.includes('UPDATE commerce.checkout_sessions')) return [[], 0];
      if (sql.includes('DELETE FROM commerce.cart_items')) return [[], 0];
      if (sql.includes('UPDATE commerce.promotion_redemptions')) return [[], 0];
      if (
        sql.includes('INSERT INTO commerce.order_status_history') ||
        sql.includes('INSERT INTO commerce.outbox_events') ||
        sql.includes('INSERT INTO commerce.event_outbox') ||
        sql.includes('UPDATE commerce.provider_events')
      ) {
        return [];
      }
      if (sql.includes('FROM commerce.wallet_top_up_intents')) return [];
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    const manager = { query } as unknown as EntityManager;
    const db = {
      query,
      transaction: <T>(cb: (m: EntityManager) => Promise<T>) => cb(manager),
    } as unknown as DataSource;

    const service = new PaymentWebhookService(db, vnpay);
    const vnpQuery: Record<string, string> = {
      vnp_Amount: '15000000',
      vnp_BankCode: 'NCB',
      vnp_BankTranNo: 'VNP157304178',
      vnp_OrderInfo: 'Pay order',
      vnp_PayDate: '20261109154900',
      vnp_ResponseCode: '00',
      vnp_TmnCode: 'CGXZLS0Z',
      vnp_TransactionNo: '157304178',
      vnp_TransactionStatus: '00',
      vnp_TxnRef: '11111111_1794214000000',
    };
    const signData = Object.keys(vnpQuery)
      .sort()
      .map(
        (key) =>
          `${key}=${encodeURIComponent(vnpQuery[key]).replace(/%20/g, '+')}`,
      )
      .join('&');
    vnpQuery.vnp_SecureHash = createHmac('sha512', hashSecret)
      .update(Buffer.from(signData, 'utf-8'))
      .digest('hex');

    const result = await service.handleVnpayCallback(vnpQuery, 'RETURN');
    expect(result).toMatchObject({
      success: true,
      code: '00',
      orderId: initialOrder.id,
      paymentId: paymentState.paymentId,
      orderStatus: 'PAID',
      paymentStatus: 'SUCCEEDED',
      applied: true,
      duplicate: false,
    });
    expect(orderState.status).toBe('PAID');
    expect(paymentState.paymentStatus).toBe('SUCCEEDED');

    const ipnReplay = await service.handleVnpayCallback(vnpQuery, 'IPN');
    expect(ipnReplay).toEqual({
      RspCode: '02',
      Message: 'Order already confirmed',
    });
  });
});
