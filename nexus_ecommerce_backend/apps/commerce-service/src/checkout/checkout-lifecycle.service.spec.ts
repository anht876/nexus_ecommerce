import { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { CheckoutLifecycleService } from './checkout-lifecycle.service.js';
import { FulfillmentInventoryClient } from './fulfillment-inventory.client.js';

function makeService(
  status: 'OPEN' | 'ORDER_CREATED' | 'EXPIRED' | 'CANCELLED' = 'OPEN',
) {
  const managerQuery = vi.fn(async (sql: string) => {
    if (sql.includes('FROM commerce.checkout_sessions')) {
      return [
        {
          id: 'checkout-1',
          buyer_user_id: 'user-1',
          status,
          is_expired: false,
          inventory_reservation_id: 'checkout-1',
          inventory_reservation_status: 'RESERVED',
        },
      ];
    }
    if (sql.includes('FROM commerce.orders')) return [{ id: 'order-1' }];
    if (sql.includes('UPDATE commerce.checkout_sessions')) return [];
    if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const manager = { query: managerQuery } as unknown as EntityManager;
  const db = {
    transaction: <T>(callback: (entityManager: EntityManager) => Promise<T>) =>
      callback(manager),
  } as unknown as DataSource;
  const fulfillment = {
    release: vi.fn(async () => undefined),
  } as unknown as FulfillmentInventoryClient;
  return {
    service: new CheckoutLifecycleService(db, fulfillment),
    managerQuery,
    fulfillment,
  };
}

describe('CheckoutLifecycleService', () => {
  it('releases a reserved promotion when the buyer cancels checkout', async () => {
    const { service, managerQuery } = makeService();

    await expect(service.cancel('user-1', 'checkout-1')).resolves.toEqual({
      checkoutSessionId: 'checkout-1',
      status: 'CANCELLED',
    });
    expect(
      managerQuery.mock.calls.some(
        ([sql]) =>
          sql.includes("SET status = 'RELEASED'") &&
          sql.includes("status = 'RESERVED'"),
      ),
    ).toBe(true);
  });

  it('releases a reservation after a terminal payment failure', async () => {
    const { service, managerQuery } = makeService();

    await expect(
      service.recordPaymentResult('checkout-1', 'FAILED'),
    ).resolves.toEqual({
      checkoutSessionId: 'checkout-1',
      status: 'CANCELLED',
    });
    expect(
      managerQuery.mock.calls.some(([sql]) =>
        sql.includes("SET status = 'RELEASED'"),
      ),
    ).toBe(true);
  });

  it('commits a reservation only for the paid order linked to checkout', async () => {
    const { service, managerQuery } = makeService();

    await expect(
      service.recordPaymentResult('checkout-1', 'SUCCEEDED', 'order-1'),
    ).resolves.toEqual({
      checkoutSessionId: 'checkout-1',
      status: 'ORDER_CREATED',
      orderId: 'order-1',
    });
    expect(
      managerQuery.mock.calls.some(
        ([sql]) =>
          sql.includes("SET status = 'COMMITTED'") &&
          sql.includes('order_id = $2'),
      ),
    ).toBe(true);
  });

  it('rejects a successful payment result before the checkout session is reserved', async () => {
    const { service } = makeService();
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('FROM commerce.checkout_sessions')) {
        return [
          {
            id: 'checkout-1',
            buyer_user_id: 'user-1',
            status: 'OPEN',
            is_expired: false,
            inventory_reservation_id: null,
            inventory_reservation_status: 'PENDING',
          },
        ];
      }
      if (sql.includes('UPDATE commerce.checkout_sessions')) return [];
      if (sql.includes('UPDATE commerce.promotion_redemptions')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    });
    const manager = { query: managerQuery } as unknown as EntityManager;
    const db = {
      transaction: <T>(
        callback: (entityManager: EntityManager) => Promise<T>,
      ) => callback(manager),
    } as unknown as DataSource;
    const lifecycle = new CheckoutLifecycleService(db, {
      release: vi.fn(async () => undefined),
    } as any);

    await expect(
      lifecycle.recordPaymentResult('checkout-1', 'SUCCEEDED', 'order-1'),
    ).rejects.toMatchObject({
      response: { code: 'CHECKOUT_SESSION_NOT_RESERVED' },
    });
  });
});
