import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { CreateRefundDto } from './dto/create-refund.dto.js';
import { OrderPaymentOperationsService } from './order-payment-operations.service.js';
import { PaymentProvider, PaymentProviderError } from './payment-provider.js';
import { FulfillmentInventoryClient } from '../checkout/fulfillment-inventory.client.js';

const payableOrder = {
  id: '11111111-1111-4111-8111-111111111111',
  buyer_user_id: 'user-1',
  status: 'PAID',
  payment_status: 'PAID',
  total_amount: '150000',
  currency_code: 'VND',
  checkout_session_id: 'checkout-1',
};

function makeService(
  options: {
    order?: typeof payableOrder;
    refundableAmount?: string;
    providerError?: PaymentProviderError;
    codOrder?: boolean;
  } = {},
) {
  let refund:
    | {
        id: string;
        order_id: string;
        payment_id: string;
        provider_refund_id: string | null;
        status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
        currency_code: string;
        amount: string;
        reason_code: string;
        failure_code: string | null;
        reconciliation_required: boolean;
      }
    | undefined;
  const queries: string[] = [];
  const order = {
    ...(options.order ?? payableOrder),
    ...(options.codOrder
      ? {
          status: 'PENDING_PAYMENT',
          payment_status: 'UNPAID',
          payment_method: 'CASH_ON_DELIVERY',
          source_type: 'DIRECT',
          address_snapshot: { city: 'Ho Chi Minh City' },
          shipping_amount: '0',
        }
      : {}),
  };
  const query = vi.fn(async (sql: string, parameters: unknown[] = []) => {
    queries.push(sql);
    if (sql.includes('FROM commerce.orders')) return [{ ...order }];
    if (
      sql.includes('FROM commerce.payments') &&
      sql.includes('idempotency_scope')
    ) {
      return [];
    }
    if (sql.includes('FROM commerce.order_items')) return [];
    if (sql.includes('INSERT INTO commerce.payments')) {
      return [
        {
          id: String(parameters[0]),
          order_id: String(parameters[1]),
          provider: 'cod',
          provider_payment_id: String(parameters[2]),
          attempt_number: 1,
          status: 'SUCCEEDED',
          currency_code: 'VND',
          amount: '150000',
          payment_method: 'CASH_ON_DELIVERY',
          failure_code: null,
        },
      ];
    }
    if (
      sql.includes('FROM commerce.refunds') &&
      sql.includes('idempotency_scope')
    ) {
      return refund ? [{ ...refund }] : [];
    }
    if (sql.includes("status = 'SUCCEEDED'")) {
      return [
        {
          id: 'payment-1',
          provider: 'mock',
          provider_payment_id: 'mock_payment_1',
          amount: order.total_amount,
          currency_code: order.currency_code,
        },
      ];
    }
    if (sql.includes('SUM(amount)')) {
      const remaining = BigInt(options.refundableAmount ?? order.total_amount);
      return [
        {
          reserved_amount: (BigInt(order.total_amount) - remaining).toString(),
        },
      ];
    }
    if (sql.includes('INSERT INTO commerce.refunds')) {
      refund = {
        id: String(parameters[0]),
        order_id: String(parameters[1]),
        payment_id: String(parameters[2]),
        provider_refund_id: null,
        status: 'PENDING',
        currency_code: String(parameters[3]),
        amount: String(parameters[4]),
        reason_code: String(parameters[5]),
        failure_code: null,
        reconciliation_required: false,
      };
      return [{ ...refund }];
    }
    if (sql.includes('UPDATE commerce.refunds')) {
      if (refund) {
        refund.provider_refund_id =
          typeof parameters[1] === 'string' ? parameters[1] : null;
        refund.status =
          typeof parameters[2] === 'string'
            ? (parameters[2] as typeof refund.status)
            : 'PENDING';
        refund.failure_code =
          typeof parameters[3] === 'string' ? parameters[3] : null;
      }
      return refund ? [{ ...refund }] : [];
    }
    if (sql.includes('INSERT INTO commerce.payment_reconciliations')) return [];
    if (sql.includes('UPDATE commerce.payment_reconciliations')) return [];
    if (sql.includes('INSERT INTO commerce.outbox_events')) return [];
    if (sql.includes('INSERT INTO commerce.event_outbox')) return [];
    if (sql.includes('INSERT INTO commerce.order_status_history')) return [];
    if (sql.includes('UPDATE commerce.orders')) return [];
    if (sql.includes('UPDATE commerce.payments')) return [];
    if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
    if (sql.includes('UPDATE commerce.checkout_sessions')) return [];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const manager = { query } as unknown as EntityManager;
  const db = {
    query,
    transaction: <T>(callback: (entityManager: EntityManager) => Promise<T>) =>
      callback(manager),
  } as unknown as DataSource;
  const fulfillment = {
    getOrderShipmentProjection: vi.fn(async () => []),
    ...(options.codOrder
      ? {
          getOrderShipmentProjection: vi.fn(async () => [
            {
              id: 'shipment-1',
              orderId: String(order.id),
              warehouseId: '22222222-2222-4222-8222-222222222222',
              carrier: 'GHN',
              serviceType: 'STANDARD',
              shippingFee: '0',
              currencyCode: 'VND',
              trackingNumber: 'GHN-order-1',
              status: 'DELIVERED',
              addressSnapshot: {},
              events: [],
            },
          ]),
        }
      : {}),
  } as unknown as FulfillmentInventoryClient;
  const provider = {
    name: 'mock',
    createIntent: vi.fn(),
    createRefund: vi.fn(async () => {
      if (options.providerError) throw options.providerError;
      return {
        providerRefundReference: 'mock_refund_1',
        status: 'PENDING' as const,
      };
    }),
    verifyWebhookSignature: vi.fn(() => false),
    parseWebhook: vi.fn(),
  } satisfies PaymentProvider;
  return {
    service: new OrderPaymentOperationsService(db, provider, fulfillment),
    query,
    provider,
    fulfillment,
    queries,
  };
}

const refundDto: CreateRefundDto = {
  amount: '50000',
  reasonCode: 'CUSTOMER_REQUEST',
  reason: 'Customer requested a partial refund.',
};

describe('OrderPaymentOperationsService', () => {
  it('confirms delivered COD payment and emits payment events', async () => {
    const { service, fulfillment, query } = makeService({ codOrder: true });

    await expect(
      service.confirmCashOnDelivery(
        'user-1',
        '11111111-1111-4111-8111-111111111111',
        'cod-confirm-1',
      ),
    ).resolves.toMatchObject({
      orderId: '11111111-1111-4111-8111-111111111111',
      status: 'PAID',
      paymentMethod: 'CASH_ON_DELIVERY',
      duplicate: false,
    });
    expect(fulfillment.getOrderShipmentProjection).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(
      query.mock.calls.filter(([sql]) =>
        sql.includes('event_type, event_version, aggregate_id'),
      ),
    ).toHaveLength(1);
  });

  it('rejects COD payment before shipment delivery', async () => {
    const { service, fulfillment } = makeService({ codOrder: true });
    fulfillment.getOrderShipmentProjection.mockResolvedValue([
      {
        id: 'shipment-1',
        orderId: '11111111-1111-4111-8111-111111111111',
        warehouseId: '22222222-2222-4222-8222-222222222222',
        carrier: 'GHN',
        serviceType: 'STANDARD',
        shippingFee: '0',
        currencyCode: 'VND',
        trackingNumber: 'GHN-order-1',
        status: 'IN_TRANSIT',
        addressSnapshot: {},
        events: [],
      },
    ]);

    await expect(
      service.confirmCashOnDelivery(
        'user-1',
        '11111111-1111-4111-8111-111111111111',
        'cod-confirm-2',
      ),
    ).rejects.toMatchObject({ response: { code: 'SHIPMENT_NOT_DELIVERED' } });
  });

  it('rejects COD key reuse across orders', async () => {
    const { service, query } = makeService({ codOrder: true });
    query.mockImplementation(
      async (sql: string, parameters: unknown[] = []) => {
        if (sql.includes('FROM commerce.orders'))
          return [
            {
              id: '11111111-1111-4111-8111-111111111111',
              buyer_user_id: 'user-1',
              status: 'PENDING_PAYMENT',
              payment_status: 'UNPAID',
              total_amount: '150000',
              currency_code: 'VND',
              checkout_session_id: 'checkout-1',
              source_type: 'DIRECT',
              payment_method: 'CASH_ON_DELIVERY',
              address_snapshot: {},
              shipping_amount: '0',
            },
          ];
        if (
          sql.includes('FROM commerce.payments') &&
          sql.includes('idempotency_key = $1')
        ) {
          return [{ order_id: 'different-order', payment_method: 'PAYOS' }];
        }
        return [];
      },
    );

    await expect(
      service.confirmCashOnDelivery(
        'user-1',
        '11111111-1111-4111-8111-111111111111',
        'reused-key',
      ),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
  });

  it('rejects cancellation by an actor who does not own the order', async () => {
    const { service } = makeService({
      order: { ...payableOrder, buyer_user_id: 'different-user' },
    });

    await expect(
      service.cancelOrder('user-1', payableOrder.id, 'cancel-request-1'),
    ).rejects.toMatchObject({
      response: { code: 'ORDER_NOT_FOUND' },
    });
  });

  it('rejects normal cancellation after fulfillment has started', async () => {
    const { service, provider } = makeService({
      order: { ...payableOrder, status: 'SHIPPED' },
    });

    await expect(
      service.cancelOrder('user-1', payableOrder.id, 'cancel-request-1'),
    ).rejects.toMatchObject({
      response: { code: 'ORDER_CANCELLATION_NOT_ALLOWED' },
    });
    expect(provider.createRefund).not.toHaveBeenCalled();
  });

  it('requests a full refund and keeps cancellation pending until provider confirmation', async () => {
    const { service, provider } = makeService();

    await expect(
      service.cancelOrder('user-1', payableOrder.id, 'cancel-request-1'),
    ).resolves.toMatchObject({
      status: 'CANCELLATION_PENDING',
      refund: {
        status: 'PENDING',
        amount: '150000',
        currencyCode: 'VND',
      },
      reconciliationRequired: false,
    });
    expect(provider.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: payableOrder.id,
        amount: '150000',
        currencyCode: 'VND',
        idempotencyKey: expect.any(String),
      }),
    );
  });

  it('rejects a partial refund that exceeds the remaining refundable balance', async () => {
    const { service, provider } = makeService({
      refundableAmount: '25000',
    });

    await expect(
      service.requestRefund(
        'user-1',
        payableOrder.id,
        'refund-request-1',
        refundDto,
      ),
    ).rejects.toMatchObject({
      response: { code: 'REFUND_AMOUNT_EXCEEDS_BALANCE' },
    });
    expect(provider.createRefund).not.toHaveBeenCalled();
  });

  it('queues a provider timeout for reconciliation instead of claiming refund success', async () => {
    const { service, queries } = makeService({
      providerError: new PaymentProviderError('PAYMENT_PROVIDER_TIMEOUT'),
    });

    await expect(
      service.requestRefund(
        'user-1',
        payableOrder.id,
        'refund-request-1',
        refundDto,
      ),
    ).resolves.toMatchObject({
      status: 'PENDING',
      reconciliationRequired: true,
      failureCode: 'PAYMENT_PROVIDER_TIMEOUT',
    });
    expect(
      queries.some((sql) =>
        sql.includes('INSERT INTO commerce.payment_reconciliations'),
      ),
    ).toBe(true);
  });

  it('uses an explicit boolean parameter for completed_at so Postgres avoids 42P08 on status', async () => {
    const { service, query } = makeService();

    await expect(
      service.requestRefund(
        'user-1',
        payableOrder.id,
        'refund-request-2',
        refundDto,
      ),
    ).resolves.toMatchObject({
      status: 'PENDING',
      providerRefundReference: 'mock_refund_1',
    });

    const updateCall = query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE commerce.refunds'),
    );
    expect(updateCall).toBeDefined();
    expect(String(updateCall?.[0])).toContain('$5::boolean');
    expect(String(updateCall?.[0])).not.toContain("$3 = 'FAILED'");
    expect(updateCall?.[1]).toHaveLength(5);
    expect(updateCall?.[1]?.[4]).toBe(false);
  });
});
