import {
  BadGatewayException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface InventoryReservationItem {
  skuId: string;
  quantity: number;
  orderItemRef?: string;
}

export interface InventoryReservation {
  reservationId: string;
  expiresAt: string;
  allocations?: Array<{
    orderItemRef: string;
    skuId: string;
    warehouseId: string;
  }>;
}

export interface ShipmentProjection {
  id: string;
  orderId: string;
  warehouseId: string;
  carrier: string;
  serviceType: string;
  shippingFee: string | number;
  currencyCode: string;
  trackingNumber: string | null;
  status: string;
  addressSnapshot: Record<string, unknown>;
  events: Array<Record<string, unknown>>;
}

interface ReservationResponse {
  data?: {
    reservationId?: unknown;
    expiresAt?: unknown;
    status?: unknown;
    allocations?: Array<{
      orderItemRef?: unknown;
      skuId?: unknown;
      warehouseId?: unknown;
    }>;
  };
}

@Injectable()
export class FulfillmentInventoryClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly ttlMinutes: number;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = (
      config.get<string>('FULFILLMENT_API_URL') ??
      'http://fulfillment-service:3000'
    ).replace(/\/+$/, '');
    this.timeoutMs = Number(
      config.get<string>('FULFILLMENT_API_TIMEOUT_MS') ?? 3000,
    );
    this.ttlMinutes = Number(
      config.get<string>('INVENTORY_RESERVATION_TTL_MINUTES') ?? 30,
    );
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1) {
      throw new Error('FULFILLMENT_API_TIMEOUT_MS must be a positive integer.');
    }
    if (!Number.isInteger(this.ttlMinutes) || this.ttlMinutes < 1) {
      throw new Error(
        'INVENTORY_RESERVATION_TTL_MINUTES must be a positive integer.',
      );
    }
  }

  async reserve(
    checkoutSessionId: string,
    buyerUserId: string,
    items: InventoryReservationItem[],
    ttlMinutes = this.ttlMinutes,
    orderId?: string,
  ): Promise<InventoryReservation> {
    if (!Number.isInteger(ttlMinutes) || ttlMinutes < 1 || ttlMinutes > 1440) {
      throw new BadGatewayException({
        code: 'INVENTORY_RESERVATION_TTL_INVALID',
        message:
          'Inventory reservation TTL must be between 1 and 1440 minutes.',
      });
    }
    const token = this.config.get<string>('FULFILLMENT_API_TOKEN');
    if (!token) {
      // Mock/stub reservation for local development when Fulfillment service is not integrated
      return {
        reservationId: checkoutSessionId,
        expiresAt: new Date(Date.now() + ttlMinutes * 60_000).toISOString(),
      };
    }

    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/inventory/reservations`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            'idempotency-key': checkoutSessionId,
          },
          body: JSON.stringify({
            reservationId: checkoutSessionId,
            checkoutSessionId,
            buyerUserId,
            ttlMinutes,
            ...(orderId ? { orderId } : {}),
            items,
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment could not confirm the inventory reservation.',
      });
    }

    if (response.status === 409) {
      let errorBody:
        | {
            code?: unknown;
            message?: unknown;
            details?: unknown;
            error?:
              | { code?: unknown; message?: unknown; details?: unknown }
              | {
                  error?: {
                    code?: unknown;
                    message?: unknown;
                    details?: unknown;
                  };
                };
          }
        | undefined;
      try {
        errorBody = (await response.json()) as typeof errorBody;
      } catch {
        // Preserve generic conflict when Fulfillment returned no JSON body.
      }

      const source: unknown = errorBody?.error ?? errorBody;
      const nestedError =
        source && typeof source === 'object' && 'error' in source
          ? (source as { error?: unknown }).error
          : undefined;
      const conflict =
        nestedError && typeof nestedError === 'object'
          ? (nestedError as {
              code?: unknown;
              message?: unknown;
              details?: unknown;
            })
          : source && typeof source === 'object'
            ? (source as {
                code?: unknown;
                message?: unknown;
                details?: unknown;
              })
            : undefined;
      throw new ConflictException({
        code:
          typeof conflict?.code === 'string'
            ? conflict.code
            : 'INVENTORY_RESERVATION_CONFLICT',
        message:
          typeof conflict?.message === 'string'
            ? conflict.message
            : 'Fulfillment could not reserve the requested inventory.',
        ...(conflict?.details !== undefined
          ? { details: conflict.details }
          : {}),
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: `Fulfillment inventory reservation failed with HTTP ${response.status}.`,
      });
    }

    let result: ReservationResponse;
    try {
      result = (await response.json()) as ReservationResponse;
    } catch {
      throw new BadGatewayException({
        code: 'FULFILLMENT_RESPONSE_INVALID',
        message:
          'Fulfillment returned invalid JSON for the inventory reservation.',
      });
    }

    const reservation = result.data;
    if (
      !reservation ||
      reservation.reservationId !== checkoutSessionId ||
      reservation.status !== 'RESERVED' ||
      typeof reservation.expiresAt !== 'string' ||
      Number.isNaN(Date.parse(reservation.expiresAt)) ||
      Date.parse(reservation.expiresAt) <= Date.now()
    ) {
      throw new BadGatewayException({
        code: 'FULFILLMENT_RESPONSE_INVALID',
        message:
          'Fulfillment returned a reservation response that does not match the Commerce contract.',
      });
    }
    return {
      reservationId: reservation.reservationId,
      expiresAt: reservation.expiresAt,
      allocations: Array.isArray(reservation.allocations)
        ? reservation.allocations
            .filter(
              (allocation) =>
                typeof allocation.orderItemRef === 'string' &&
                typeof allocation.skuId === 'string' &&
                typeof allocation.warehouseId === 'string',
            )
            .map((allocation) => ({
              orderItemRef: allocation.orderItemRef as string,
              skuId: allocation.skuId as string,
              warehouseId: allocation.warehouseId as string,
            }))
        : undefined,
    };
  }

  async getOrderShipmentProjection(
    orderId: string,
  ): Promise<ShipmentProjection[]> {
    const token = this.config.get<string>('FULFILLMENT_API_TOKEN');
    if (!token) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment shipment status is unavailable.',
      });
    }
    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/shipping/orders/${encodeURIComponent(orderId)}`,
        {
          headers: {
            authorization: `Bearer ${token}`,
            'x-calling-service': 'commerce',
            'x-service-token': token,
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment shipment status is unavailable.',
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment shipment status is unavailable.',
      });
    }
    let result: { data?: unknown };
    try {
      result = (await response.json()) as { data?: unknown };
    } catch {
      throw new BadGatewayException({
        code: 'FULFILLMENT_RESPONSE_INVALID',
        message: 'Fulfillment returned an invalid shipment response.',
      });
    }
    return Array.isArray(result.data)
      ? (result.data as ShipmentProjection[])
      : [];
  }

  async createShipment(
    input: {
      orderId: string;
      warehouseId: string;
      carrier: string;
      serviceType: string;
      shippingFee: number;
      address: Record<string, unknown>;
      parcel: Record<string, unknown>;
    },
    idempotencyKey: string,
  ): Promise<Record<string, unknown>> {
    const token = this.config.get<string>('FULFILLMENT_API_TOKEN');
    if (!token) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment shipment creation is unavailable.',
      });
    }
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/internal/shipping/shipments`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
          'x-calling-service': 'commerce',
          'x-service-token': token,
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment shipment creation is unavailable.',
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment shipment creation is unavailable.',
      });
    }
    let result: { data?: unknown };
    try {
      result = (await response.json()) as { data?: unknown };
    } catch {
      throw new BadGatewayException({
        code: 'FULFILLMENT_RESPONSE_INVALID',
        message: 'Fulfillment returned an invalid shipment response.',
      });
    }
    return (result.data ?? {}) as Record<string, unknown>;
  }

  async release(reservationId: string): Promise<void> {
    const token = this.config.get<string>('FULFILLMENT_API_TOKEN');
    if (!token) {
      return;
    }

    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/inventory/reservations/${encodeURIComponent(reservationId)}`,
        {
          method: 'DELETE',
          headers: {
            authorization: `Bearer ${token}`,
            'idempotency-key': `release:${reservationId}`,
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: 'Fulfillment could not release the inventory reservation.',
      });
    }
    if (!response.ok && response.status !== 404) {
      throw new ServiceUnavailableException({
        code: 'FULFILLMENT_UNAVAILABLE',
        message: `Fulfillment inventory release failed with HTTP ${response.status}.`,
      });
    }
  }
}
