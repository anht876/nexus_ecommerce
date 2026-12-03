import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FulfillmentInventoryClient } from './fulfillment-inventory.client.js';

function makeClient() {
  const config = {
    get: (key: string) =>
      ({
        FULFILLMENT_API_URL: 'http://fulfillment.test',
        FULFILLMENT_API_TIMEOUT_MS: '100',
        INVENTORY_RESERVATION_TTL_MINUTES: '30',
        FULFILLMENT_API_TOKEN: 'service-token',
      })[key],
  } as ConfigService;
  return new FulfillmentInventoryClient(config);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FulfillmentInventoryClient', () => {
  it('sends the stable checkout idempotency key and 30-minute reservation request', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            data: {
              reservationId: 'checkout-1',
              expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
              status: 'RESERVED',
            },
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await makeClient().reserve('checkout-1', 'user-1', [
      { skuId: 'sku-1', quantity: 2 },
    ]);

    expect(result.reservationId).toBe('checkout-1');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect((request.headers as Record<string, string>)['idempotency-key']).toBe(
      'checkout-1',
    );
    if (typeof request.body !== 'string') {
      throw new Error('Expected the reservation request body to be JSON text.');
    }
    expect(JSON.parse(request.body)).toMatchObject({
      reservationId: 'checkout-1',
      checkoutSessionId: 'checkout-1',
      ttlMinutes: 30,
      items: [{ skuId: 'sku-1', quantity: 2 }],
    });
  });

  it('sends order allocation fields and parses returned allocations', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            data: {
              reservationId: 'checkout-1',
              expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
              status: 'RESERVED',
              allocations: [
                {
                  orderItemRef: 'line-1',
                  skuId: 'sku-1',
                  warehouseId: 'warehouse-1',
                },
              ],
            },
          }),
          { status: 201 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await makeClient().reserve(
      'checkout-1',
      'user-1',
      [{ skuId: 'sku-1', quantity: 2, orderItemRef: 'line-1' }],
      30,
      'order-1',
    );

    expect(result.allocations).toEqual([
      {
        orderItemRef: 'line-1',
        skuId: 'sku-1',
        warehouseId: 'warehouse-1',
      },
    ]);
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      orderId: 'order-1',
      items: [{ orderItemRef: 'line-1' }],
    });
  });

  it('preserves Fulfillment stock conflict details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          new Response(
            JSON.stringify({
              code: 'INVENTORY_INSUFFICIENT',
              message: 'Not enough available stock.',
              details: { skuId: 'sku-1', available: 1, requested: 2 },
            }),
            { status: 409, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    await expect(
      makeClient().reserve('checkout-1', 'user-1', [
        { skuId: 'sku-1', quantity: 2 },
      ]),
    ).rejects.toMatchObject({
      response: {
        code: 'INVENTORY_INSUFFICIENT',
        message: 'Not enough available stock.',
        details: { skuId: 'sku-1', available: 1, requested: 2 },
      },
    });
  });

  it('preserves the standard API error envelope from Fulfillment', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          new Response(
            JSON.stringify({
              data: null,
              meta: { requestId: 'request-1' },
              error: {
                code: 'IDEMPOTENCY_KEY_REUSED',
                message: 'The same reservationId was already used.',
              },
            }),
            { status: 409, headers: { 'content-type': 'application/json' } },
          ),
      ),
    );

    await expect(
      makeClient().reserve('checkout-1', 'user-1', [
        { skuId: 'sku-1', quantity: 2 },
      ]),
    ).rejects.toMatchObject({
      response: {
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'The same reservationId was already used.',
      },
    });
  });

  it('uses a generic conflict when Fulfillment returns no error body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          new Response(null, { status: 409 }),
      ),
    );

    await expect(
      makeClient().reserve('checkout-1', 'user-1', [
        { skuId: 'sku-1', quantity: 2 },
      ]),
    ).rejects.toMatchObject({
      response: { code: 'INVENTORY_RESERVATION_CONFLICT' },
    });
  });

  it('surfaces timeouts as unavailable so the caller can retry with the same reservation ID', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
        throw new Error('timeout');
      }),
    );

    await expect(
      makeClient().reserve('checkout-1', 'user-1', [
        { skuId: 'sku-1', quantity: 2 },
      ]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('creates a shipment through the Commerce-only Fulfillment route', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: { shipmentId: 'shipment-1' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      makeClient().createShipment(
        {
          orderId: '11111111-1111-4111-8111-111111111111',
          warehouseId: '22222222-2222-4222-8222-222222222222',
          carrier: 'GHN',
          serviceType: 'STANDARD',
          shippingFee: 0,
          address: { city: 'Ho Chi Minh City' },
          parcel: { itemCount: 2 },
        },
        'cod-checkout:checkout-1',
      ),
    ).resolves.toMatchObject({ shipmentId: 'shipment-1' });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://fulfillment.test/internal/shipping/shipments',
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect((request.headers as Record<string, string>)['idempotency-key']).toBe(
      'cod-checkout:checkout-1',
    );
  });

  it('treats releasing a missing reservation as an idempotent success', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, { status: 404 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(makeClient().release('checkout-1')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'DELETE' });
  });
});
