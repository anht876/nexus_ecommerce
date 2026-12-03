import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { maskSensitiveData } from '@nexus/event-bus';
import type { CarrierAdapter, CarrierQuoteOption } from './carrier.adapter.js';
import {
  CarrierCircuitOpenError,
  CarrierUnavailableError,
} from './carrier.adapter.js';
import { GhnCarrierAdapter, GhtkCarrierAdapter } from './carrier.adapters.js';
import type {
  ShipmentCreateDto,
  ShipmentEventDto,
  ShippingQuoteDto,
} from './shipping.dto.js';

const TERMINAL_STATUSES = new Set([
  'DELIVERED',
  'FAILED',
  'RETURNED',
  'CANCELLED',
]);
const STATUS_ORDER = [
  'PENDING',
  'READY_FOR_PICKUP',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);
  private readonly adapters = new Map<string, CarrierAdapter>();
  private readonly failures = new Map<
    string,
    { count: number; openUntil: number }
  >();

  constructor(private readonly db: DataSource) {
    const configured = (process.env.SUPPORTED_CARRIERS ?? 'GHN,GHTK')
      .split(',')
      .map((carrier) => carrier.trim().toUpperCase())
      .filter(Boolean);
    const known = new Map<string, CarrierAdapter>([
      ['GHN', new GhnCarrierAdapter()],
      ['GHTK', new GhtkCarrierAdapter()],
    ]);
    for (const carrier of configured) {
      const adapter = known.get(carrier);
      if (adapter) this.adapters.set(carrier, adapter);
    }
  }

  async listShipments(orderId?: string) {
    const params: string[] = [];
    const where = orderId ? (params.push(orderId), 's.order_id = $1') : 'TRUE';
    const shipments = await this.db.query(
      `SELECT s.id, s.order_id AS "orderId", s.warehouse_id AS "warehouseId",
              w.code AS "warehouseCode", s.carrier, s.service_type AS "serviceType",
              s.shipping_fee AS "shippingFee", s.currency_code AS "currencyCode",
              s.tracking_number AS "trackingNumber", s.provider_reference AS "providerReference",
              s.status, s.address_snapshot AS "addressSnapshot",
              s.requested_at AS "requestedAt", s.created_at AS "createdAt",
              s.updated_at AS "updatedAt"
       FROM fulfillment.shipments s
       INNER JOIN fulfillment.warehouses w ON w.id = s.warehouse_id
       WHERE ${where}
       ORDER BY s.created_at DESC, s.id DESC`,
      params,
    );
    return shipments;
  }

  async getOrderShipmentProjection(orderId: string) {
    const shipments = await this.listShipments(orderId);
    if (!shipments.length) return [];

    const eventsByShipment = await Promise.all(
      shipments.map(
        async (shipment: { id: string }) =>
          [shipment.id, await this.listEvents(shipment.id, false)] as const,
      ),
    );
    const eventMap = new Map(eventsByShipment);
    return shipments.map((shipment: { id: string }) => ({
      ...shipment,
      events: eventMap.get(shipment.id) ?? [],
    }));
  }

  async getShipment(id: string) {
    const shipments = await this.db.query(
      `SELECT s.id, s.order_id AS "orderId", s.warehouse_id AS "warehouseId",
              w.code AS "warehouseCode", s.carrier, s.service_type AS "serviceType",
              s.shipping_fee AS "shippingFee", s.currency_code AS "currencyCode",
              s.tracking_number AS "trackingNumber", s.provider_reference AS "providerReference",
              s.status, s.address_snapshot AS "addressSnapshot",
              s.requested_at AS "requestedAt", s.created_at AS "createdAt",
              s.updated_at AS "updatedAt"
       FROM fulfillment.shipments s
       INNER JOIN fulfillment.warehouses w ON w.id = s.warehouse_id
       WHERE s.id = $1`,
      [id],
    );
    if (!shipments[0]) {
      throw new NotFoundException({
        code: 'SHIPMENT_NOT_FOUND',
        message: 'Shipment was not found.',
      });
    }
    return shipments[0];
  }

  async listEvents(shipmentId: string, validateShipment = true) {
    if (validateShipment) await this.getShipment(shipmentId);
    return this.db.query(
      `SELECT id, carrier_event_id AS "carrierEventId",
              external_status AS "externalStatus", internal_status AS "internalStatus",
              occurred_at AS "occurredAt", received_at AS "receivedAt"
       FROM fulfillment.shipment_events
       WHERE shipment_id = $1
       ORDER BY occurred_at NULLS LAST, id`,
      [shipmentId],
    );
  }

  async getQuotes(input: ShippingQuoteDto) {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const rows = await this.db.query(
      `SELECT id, options_json AS "options", expires_at AS "expiresAt", created_at AS "createdAt"
       FROM fulfillment.shipping_quotes
       WHERE request_hash = $1 AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [requestHash],
    );
    if (rows[0]) {
      return {
        requestHash,
        options: rows[0].options ?? [],
        expiresAt: rows[0].expiresAt,
      };
    }

    const options = await this.collectCarrierQuotes(input);
    if (!options.length) {
      throw new ServiceUnavailableException({
        code: 'NO_CARRIER_AVAILABLE',
        message: 'No shipping carrier is available.',
      });
    }
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await this.db.query(
      `INSERT INTO fulfillment.shipping_quotes (request_hash, options_json, expires_at)
       VALUES ($1, $2::jsonb, $3)`,
      [requestHash, JSON.stringify(options), expiresAt],
    );
    return { requestHash, options, expiresAt };
  }

  async createShipment(input: ShipmentCreateDto, idempotencyKey?: string) {
    const key =
      idempotencyKey?.trim() ||
      `${input.orderId}:${input.carrier}:${input.warehouseId}`;
    const adapter = this.getAdapter(input.carrier);
    return this.db.transaction(async (manager) => {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`fulfillment:shipment:${input.orderId}:${key}`],
      );
      const existing = await manager.query(
        `SELECT id, order_id AS "orderId", warehouse_id AS "warehouseId", carrier,
                service_type AS "serviceType", shipping_fee AS "shippingFee",
                currency_code AS "currencyCode", tracking_number AS "trackingNumber",
                provider_reference AS "providerReference", status,
                address_snapshot AS "addressSnapshot", requested_at AS "requestedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM fulfillment.shipments
         WHERE order_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [input.orderId, key],
      );
      if (existing[0]?.providerReference) return existing[0];
      const shipmentId = existing[0]?.id ?? randomUUID();
      if (!existing[0]) {
        await manager.query(
          `INSERT INTO fulfillment.shipments
            (id, order_id, warehouse_id, carrier, service_type, shipping_fee,
             currency_code, idempotency_key, status, address_snapshot)
           VALUES ($1,$2,$3,$4,$5,$6,'VND',$7,'PENDING',$8::jsonb)`,
          [
            shipmentId,
            input.orderId,
            input.warehouseId,
            adapter.carrier,
            input.serviceType ?? 'STANDARD',
            input.shippingFee,
            key,
            JSON.stringify(input.address),
          ],
        );
      }
      const provider = await this.callCarrier(adapter, () =>
        adapter.createShipment({
          ...input,
          serviceType: input.serviceType ?? 'STANDARD',
          idempotencyKey: key,
          warehouseCode: input.warehouseId,
        }),
      );
      await manager.query(
        `UPDATE fulfillment.shipments
         SET tracking_number = $2, provider_reference = $3,
             status = 'READY_FOR_PICKUP', updated_at = NOW()
         WHERE id = $1`,
        [shipmentId, provider.trackingNumber, provider.providerReference],
      );
      await this.insertOutbox(manager, 'ShipmentCreated', shipmentId, {
        shipmentId,
        orderId: input.orderId,
        carrier: adapter.carrier,
        serviceType: input.serviceType ?? 'STANDARD',
        trackingNumber: provider.trackingNumber,
        providerReference: provider.providerReference,
        status: 'READY_FOR_PICKUP',
      });
      const [created] = await manager.query(
        `SELECT id, order_id AS "orderId", warehouse_id AS "warehouseId", carrier,
                service_type AS "serviceType", shipping_fee AS "shippingFee",
                currency_code AS "currencyCode", tracking_number AS "trackingNumber",
                provider_reference AS "providerReference", status,
                address_snapshot AS "addressSnapshot", requested_at AS "requestedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM fulfillment.shipments WHERE id = $1`,
        [shipmentId],
      );
      return created;
    });
  }

  async updateShipmentStatus(shipmentId: string, input: ShipmentEventDto) {
    const shipment = await this.getShipment(shipmentId);
    const adapter = this.getAdapter(shipment.carrier);
    const internalStatus = adapter.normalizeStatus(input).internalStatus;
    const occurredAt = input.occurredAt
      ? new Date(input.occurredAt)
      : new Date();
    if (Number.isNaN(occurredAt.valueOf())) {
      throw new BadRequestException({
        code: 'SHIPMENT_EVENT_DATE_INVALID',
        message: 'Shipment event date is invalid.',
      });
    }
    return this.db.transaction(async (manager) => {
      if (input.carrierEventId) {
        const duplicate = await manager.query(
          `SELECT id FROM fulfillment.shipment_events WHERE shipment_id = $1 AND carrier_event_id = $2 LIMIT 1`,
          [shipmentId, input.carrierEventId],
        );
        if (duplicate[0])
          return { shipmentId, status: shipment.status, duplicate: true };
      }
      const current = await manager.query(
        `SELECT status, updated_at AS "updatedAt" FROM fulfillment.shipments WHERE id = $1 FOR UPDATE`,
        [shipmentId],
      );
      const currentStatus = String(current[0]?.status ?? shipment.status);
      if (
        TERMINAL_STATUSES.has(currentStatus) ||
        this.isStale(currentStatus, internalStatus)
      ) {
        return { shipmentId, status: currentStatus, ignored: true };
      }
      const payloadHash = createHash('sha256')
        .update(JSON.stringify(input.rawPayload ?? input))
        .digest('hex');
      await manager.query(
        `INSERT INTO fulfillment.shipment_events
          (shipment_id, carrier_event_id, external_status, internal_status, occurred_at, payload_hash, raw_payload_masked)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
         ON CONFLICT (shipment_id, carrier_event_id) WHERE carrier_event_id IS NOT NULL DO NOTHING`,
        [
          shipmentId,
          input.carrierEventId ?? null,
          input.externalStatus,
          internalStatus,
          occurredAt,
          payloadHash,
          JSON.stringify(maskSensitiveData(input.rawPayload ?? input)),
        ],
      );
      await manager.query(
        `UPDATE fulfillment.shipments SET status = $2, updated_at = NOW() WHERE id = $1`,
        [shipmentId, internalStatus],
      );
      if (internalStatus !== 'PENDING') {
        await this.insertOutbox(
          manager,
          this.eventTypeForStatus(internalStatus),
          shipmentId,
          {
            shipmentId,
            orderId: shipment.orderId,
            status: internalStatus,
            externalStatus: input.externalStatus,
            occurredAt: occurredAt.toISOString(),
          },
        );
      }
      return { shipmentId, status: internalStatus, duplicate: false };
    });
  }

  private async collectCarrierQuotes(
    input: ShippingQuoteDto,
  ): Promise<CarrierQuoteOption[]> {
    const options: CarrierQuoteOption[] = [];
    for (const adapter of this.adapters.values()) {
      try {
        options.push(
          await this.callCarrier(adapter, () => adapter.quote(input)),
        );
      } catch (error) {
        this.logger.warn(
          `Carrier quote failed for ${adapter.carrier}: ${(error as Error).message}`,
        );
      }
    }
    return options;
  }

  private getAdapter(carrier: string): CarrierAdapter {
    const adapter = this.adapters.get(carrier.trim().toUpperCase());
    if (!adapter)
      throw new BadRequestException({
        code: 'CARRIER_UNSUPPORTED',
        message: 'Carrier is not supported.',
      });
    return adapter;
  }

  private async callCarrier<T>(
    adapter: CarrierAdapter,
    operation: () => Promise<T>,
  ): Promise<T> {
    const state = this.failures.get(adapter.carrier);
    if (state && state.openUntil > Date.now())
      throw new CarrierCircuitOpenError(adapter.carrier);
    const retries = Math.max(1, Number(process.env.SHIPPING_RETRY_LIMIT ?? 3));
    const timeoutMs = Math.max(
      100,
      Number(process.env.SHIPPING_API_TIMEOUT_MS ?? 3000),
    );
    let lastError: unknown;
    for (let attempt = 0; attempt < retries; attempt += 1) {
      try {
        const result = await Promise.race([
          operation(),
          new Promise<never>((_, reject) =>
            setTimeout(
              () =>
                reject(
                  new CarrierUnavailableError('Carrier request timed out.'),
                ),
              timeoutMs,
            ),
          ),
        ]);
        this.failures.delete(adapter.carrier);
        return result;
      } catch (error) {
        lastError = error;
        if (attempt + 1 < retries)
          await new Promise((resolve) =>
            setTimeout(resolve, 50 * 2 ** attempt),
          );
      }
    }
    const failures = (this.failures.get(adapter.carrier)?.count ?? 0) + 1;
    this.failures.set(adapter.carrier, {
      count: failures,
      openUntil: Date.now() + (failures >= 3 ? 30_000 : 0),
    });
    throw lastError;
  }

  private isStale(current: string, next: string): boolean {
    const currentIndex = STATUS_ORDER.indexOf(current);
    const nextIndex = STATUS_ORDER.indexOf(next);
    return currentIndex >= 0 && nextIndex >= 0 && nextIndex < currentIndex;
  }

  private eventTypeForStatus(status: string): string {
    return (
      {
        PICKED_UP: 'ShipmentPickedUp',
        IN_TRANSIT: 'ShipmentInTransit',
        OUT_FOR_DELIVERY: 'ShipmentInTransit',
        DELIVERED: 'ShipmentDelivered',
        FAILED: 'ShipmentFailed',
        RETURNED: 'ShipmentReturned',
      }[status] ?? 'ShipmentInTransit'
    );
  }

  private async insertOutbox(
    manager: EntityManager,
    eventType: string,
    aggregateId: string,
    payload: Record<string, unknown>,
  ) {
    await manager.query(
      `INSERT INTO fulfillment.outbox_events (event_id, aggregate_type, aggregate_id, event_type, payload)
       VALUES ($1,'SHIPMENT',$2,$3,$4::jsonb) ON CONFLICT (event_id) DO NOTHING`,
      [randomUUID(), aggregateId, eventType, JSON.stringify(payload)],
    );
  }

  private numberValue(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }
}
