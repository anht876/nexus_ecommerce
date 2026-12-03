import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type EventEnvelope } from '@nexus/event-bus';
import {
  CONSUMER_TOPOLOGY,
  RabbitMQConnection,
  RabbitMQConsumer,
  declareTopology,
  loadRabbitMQConfig,
} from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { FulfillmentInventoryClient } from '../checkout/fulfillment-inventory.client.js';

const QUEUE = 'commerce-service.events';

@Injectable()
export class AuctionOrdersConsumerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AuctionOrdersConsumerService.name);
  private started = false;
  private retryTimer?: NodeJS.Timeout;
  private readonly removeDisconnectListener: () => void;

  constructor(
    private readonly db: DataSource,
    private readonly connection: RabbitMQConnection,
    private readonly consumer: RabbitMQConsumer,
    private readonly fulfillment: FulfillmentInventoryClient,
    private readonly config: ConfigService,
  ) {
    this.removeDisconnectListener = connection.onDisconnect(() => {
      this.started = false;
      void this.start();
    });
  }

  onModuleInit(): void {
    if (
      this.config.get<string>('COMMERCE_AUCTION_CONSUMER_ENABLED') === 'false'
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
      this.logger.log(`Auction order consumer listening on ${QUEUE}.`);
    } catch (error) {
      this.logger.warn(
        `Auction order consumer is not ready: ${(error as Error).message}`,
      );
    }
  }

  async handleEnvelope(envelope: EventEnvelope): Promise<'ack'> {
    if (envelope.eventType === 'AuctionWon') {
      await this.handleWon(envelope);
    } else if (envelope.eventType === 'AuctionPaymentTimeout') {
      await this.handleTimeout(envelope);
    } else if (envelope.eventType === 'OrderPaid') {
      await this.handlePaid(envelope);
    }
    return 'ack';
  }

  private async handleWon(envelope: EventEnvelope): Promise<void> {
    const payload = envelope.payload as Record<string, unknown>;
    const required = [
      payload.auctionId,
      payload.productId,
      payload.skuId,
      payload.winnerId,
      payload.sellerId,
      payload.finalPrice,
      payload.paymentDeadline,
    ];
    if (
      required.some((value) => typeof value !== 'string') ||
      payload.quantity !== 1 ||
      payload.currency !== 'VND' ||
      !/^(0|[1-9]\d*)(?:\.0{1,2})?$/.test(String(payload.finalPrice))
    ) {
      throw new Error('AUCTION_WON_CONTRACT_INVALID');
    }
    const [existing] = (await this.db.query(
      `SELECT inventory_reservation_id FROM commerce.auction_order_requests
       WHERE auction_id=$1`,
      [payload.auctionId],
    )) as Array<{ inventory_reservation_id: string }>;
    if (existing) return;

    const deadline = new Date(String(payload.paymentDeadline));
    const ttlMinutes = Math.ceil((deadline.getTime() - Date.now()) / 60_000);
    if (ttlMinutes < 1 || ttlMinutes > 1440) {
      throw new Error('AUCTION_PAYMENT_DEADLINE_INVALID');
    }
    const reservation = await this.fulfillment.reserve(
      String(payload.auctionId),
      String(payload.winnerId),
      [{ skuId: String(payload.skuId), quantity: 1 }],
      ttlMinutes,
    );

    await this.db.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO commerce.auction_order_requests (
           auction_id, settlement_id, buyer_user_id, seller_user_id,
           product_id, sku_id, quantity, final_price, currency_code,
           payment_deadline, inventory_reservation_id,
           inventory_reservation_expires_at, status
         ) VALUES ($1,$2,$3,$4,$5,$6,1,$7,'VND',$8,$1,$9,'AWAITING_ADDRESS')
         ON CONFLICT (auction_id) DO NOTHING`,
        [
          payload.auctionId,
          payload.settlementId ?? payload.auctionId,
          payload.winnerId,
          payload.sellerId,
          payload.productId,
          payload.skuId,
          String(payload.finalPrice).split('.')[0],
          deadline,
          reservation.expiresAt,
        ],
      );
      await manager.query(
        `INSERT INTO commerce.processed_messages (message_id, consumer_name)
         VALUES ($1,$2) ON CONFLICT (message_id,consumer_name) DO NOTHING`,
        [envelope.eventId, QUEUE],
      );
    });
  }

  private async handleTimeout(envelope: EventEnvelope): Promise<void> {
    const payload = envelope.payload as Record<string, unknown>;
    if (typeof payload.auctionId !== 'string') {
      throw new Error('AUCTION_PAYMENT_TIMEOUT_CONTRACT_INVALID');
    }
    const requests = (await this.db.query(
      `SELECT inventory_reservation_id FROM commerce.auction_order_requests
       WHERE auction_id=$1 AND status IN ('AWAITING_ADDRESS','ORDER_CREATED')`,
      [payload.auctionId],
    )) as Array<{ inventory_reservation_id: string }>;
    if (requests[0]) {
      await this.fulfillment.release(requests[0].inventory_reservation_id);
    }
    await this.db.transaction(async (manager) => {
      const claimed = await manager.query(
        `INSERT INTO commerce.processed_messages (message_id, consumer_name)
         VALUES ($1,$2) ON CONFLICT (message_id,consumer_name) DO NOTHING
         RETURNING id`,
        [envelope.eventId, QUEUE],
      );
      if (!claimed.length) return;
      const rows = (await manager.query(
        `UPDATE commerce.auction_order_requests
         SET status='TIMED_OUT', updated_at=NOW()
         WHERE auction_id=$1 AND status IN ('AWAITING_ADDRESS','ORDER_CREATED')
         RETURNING inventory_reservation_id, order_id`,
        [payload.auctionId],
      )) as Array<{
        inventory_reservation_id: string;
        order_id: string | null;
      }>;
      if (rows[0]?.order_id) {
        await manager.query(
          `UPDATE commerce.payments SET status='CANCELLED', updated_at=NOW()
           WHERE order_id=$1 AND status IN ('PENDING','AUTHORIZED')`,
          [rows[0].order_id],
        );
        await manager.query(
          `UPDATE commerce.orders SET status='CANCELLED', payment_status='FAILED', updated_at=NOW()
           WHERE id=$1 AND status='PENDING_PAYMENT'`,
          [rows[0].order_id],
        );
      }
    });
  }

  private async handlePaid(envelope: EventEnvelope): Promise<void> {
    const payload = envelope.payload as Record<string, unknown>;
    if (typeof payload.orderId !== 'string') {
      throw new Error('ORDER_PAID_CONTRACT_INVALID');
    }
    await this.db.transaction(async (manager) => {
      const claimed = await manager.query(
        `INSERT INTO commerce.processed_messages (message_id,consumer_name)
         VALUES ($1,$2) ON CONFLICT (message_id,consumer_name) DO NOTHING
         RETURNING id`,
        [envelope.eventId, `${QUEUE}.order-paid`],
      );
      if (!claimed.length) return;
      await manager.query(
        `UPDATE commerce.auction_order_requests
         SET status='PAID', updated_at=NOW()
         WHERE order_id=$1 AND status='ORDER_CREATED'`,
        [payload.orderId],
      );
    });
  }
}
