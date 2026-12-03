import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  CONSUMER_TOPOLOGY,
  RabbitMQConnection,
  RabbitMQConsumer,
  declareTopology,
  loadRabbitMQConfig,
} from '@nexus/rabbitmq';
import {
  defaultEventRegistry,
  type EventEnvelope,
  type InventoryReservationRequestPayloadV1,
  type OrderPaidPayloadV1,
} from '@nexus/event-bus';
import { ReservationsService } from '../inventory/reservations/reservations.service.js';
import { ShippingService } from '../shipping/shipping.service.js';

const QUEUE = 'fulfillment-service.events';
const CONSUMER_NAME = `${QUEUE}.order-paid`;
const RELEASE_CONSUMER_NAME = `${QUEUE}.inventory-release`;
const COMMIT_CONSUMER_NAME = `${QUEUE}.inventory-commit`;
const RELEASE_EVENT = 'InventoryReleaseRequested';
const COMMIT_EVENT = 'InventoryCommitRequested';

@Injectable()
export class OrderPaidConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderPaidConsumer.name);
  private started = false;
  private retryTimer?: NodeJS.Timeout;
  private readonly removeDisconnectListener: () => void;

  constructor(
    private readonly db: DataSource,
    private readonly connection: RabbitMQConnection,
    private readonly consumer: RabbitMQConsumer,
    private readonly reservations: ReservationsService,
    private readonly shipping: ShippingService,
    private readonly config: ConfigService,
  ) {
    this.removeDisconnectListener = connection.onDisconnect(() => {
      this.started = false;
      void this.start();
    });
  }

  onModuleInit(): void {
    if (
      this.config.get<string>('FULFILLMENT_ORDER_PAID_CONSUMER_ENABLED') ===
      'false'
    )
      return;
    void this.start();
    this.retryTimer = setInterval(() => void this.start(), 5000);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.retryTimer) clearInterval(this.retryTimer);
    this.removeDisconnectListener();
    await this.consumer.close();
  }

  private async start(): Promise<void> {
    if (this.started) return;
    try {
      const topology = CONSUMER_TOPOLOGY.filter((item) => item.queue === QUEUE);
      const channel = await this.connection.createChannel();
      try {
        await declareTopology(channel, topology);
      } finally {
        await channel.close().catch(() => undefined);
      }
      await this.consumer.consume({
        queue: QUEUE,
        retryProfile: topology[0].retryProfile,
        prefetch: loadRabbitMQConfig().prefetch,
        handler: (envelope) => this.handleEnvelope(envelope),
      });
      this.started = true;
      this.logger.log(`OrderPaid consumer listening on ${QUEUE}.`);
    } catch (error) {
      this.logger.warn(
        `OrderPaid consumer is not ready: ${(error as Error).message}`,
      );
    }
  }

  async handleEnvelope(envelope: EventEnvelope): Promise<'ack'> {
    if (
      (envelope.eventType === RELEASE_EVENT ||
        envelope.eventType === COMMIT_EVENT) &&
      envelope.eventVersion === 1
    ) {
      return this.handleInventoryReservation(envelope);
    }
    if (envelope.eventType !== 'OrderPaid' || envelope.eventVersion !== 1) {
      throw new Error('ORDER_PAID_CONTRACT_INVALID');
    }
    const definition = defaultEventRegistry.get('OrderPaid', 1);
    const parsed = definition?.schema.safeParse(envelope.payload);
    if (!parsed?.success) throw new Error('ORDER_PAID_CONTRACT_INVALID');
    const payload = parsed.data as OrderPaidPayloadV1;

    const result = await this.db.transaction(async (manager) => {
      const alreadyProcessed = await manager.query(
        `SELECT id FROM fulfillment.processed_messages
         WHERE message_id = $1 AND consumer_name = $2
         LIMIT 1
         FOR UPDATE`,
        [envelope.eventId, CONSUMER_NAME],
      );
      if (alreadyProcessed.length) return 'processed' as const;
      const existingShipment = await manager.query(
        `SELECT id FROM fulfillment.shipments WHERE order_id = $1 LIMIT 1`,
        [payload.orderId],
      );
      if (existingShipment[0]) return 'existing-shipment' as const;
      const rows = await manager.query(
        `SELECT a.warehouse_id AS "warehouseId", w.code AS "warehouseCode"
         FROM fulfillment.stock_allocations a
         INNER JOIN fulfillment.warehouses w ON w.id = a.warehouse_id
         WHERE a.order_id = $1 AND a.status = 'ALLOCATED'
         ORDER BY a.created_at, a.id
         LIMIT 1`,
        [payload.orderId],
      );
      const allocation = rows[0];
      if (!allocation) return 'no-allocation' as const;
      return {
        orderId: payload.orderId,
        warehouseId: allocation.warehouseId,
        warehouseCode: allocation.warehouseCode,
        address: payload.shippingAddress ?? {},
        shippingFee: Number(payload.shippingFee ?? 0),
        carrier: process.env.DEFAULT_CARRIER ?? 'GHN',
        serviceType: 'STANDARD',
        parcel: {
          itemCount:
            payload.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 1,
        },
      };
    });
    if (result === 'processed' || result === 'existing-shipment') return 'ack';
    if (result === 'no-allocation') {
      throw new Error('ORDER_STOCK_ALLOCATION_NOT_READY');
    }
    await this.shipping.createShipment(
      {
        orderId: result.orderId,
        warehouseId: result.warehouseId,
        carrier: result.carrier,
        serviceType: result.serviceType,
        shippingFee: result.shippingFee,
        address: result.address,
        parcel: result.parcel,
      },
      `order-paid:${envelope.eventId}`,
    );
    await this.db.query(
      `INSERT INTO fulfillment.processed_messages (message_id, consumer_name)
       VALUES ($1, $2)
       ON CONFLICT (message_id, consumer_name) DO NOTHING`,
      [envelope.eventId, CONSUMER_NAME],
    );
    return 'ack';
  }

  private async handleInventoryReservation(
    envelope: EventEnvelope,
  ): Promise<'ack'> {
    const eventType = envelope.eventType;
    const definition = defaultEventRegistry.get(eventType, 1);
    const parsed = definition?.schema.safeParse(envelope.payload);
    if (!parsed?.success) {
      throw new Error('INVENTORY_RESERVATION_CONTRACT_INVALID');
    }
    const payload = parsed.data as InventoryReservationRequestPayloadV1;
    const consumerName =
      eventType === RELEASE_EVENT
        ? RELEASE_CONSUMER_NAME
        : COMMIT_CONSUMER_NAME;
    const alreadyProcessed = await this.db.query(
      `SELECT id FROM fulfillment.processed_messages
       WHERE message_id = $1 AND consumer_name = $2
       LIMIT 1`,
      [envelope.eventId, consumerName],
    );
    if (alreadyProcessed.length) return 'ack';

    if (eventType === RELEASE_EVENT) {
      await this.reservations.release(
        payload.reservationId,
        `release:${envelope.eventId}`,
      );
    } else {
      await this.reservations.commit(payload.reservationId);
    }

    await this.db.query(
      `INSERT INTO fulfillment.processed_messages (message_id, consumer_name)
       VALUES ($1, $2)
       ON CONFLICT (message_id, consumer_name) DO NOTHING`,
      [envelope.eventId, consumerName],
    );
    return 'ack';
  }
}
