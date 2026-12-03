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

const CONSUMER_NAME = 'auction-service.events';

@Injectable()
export class AuctionSettlementConsumerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AuctionSettlementConsumerService.name);
  private retryTimer?: NodeJS.Timeout;
  private started = false;
  private readonly removeDisconnectListener: () => void;

  constructor(
    private readonly db: DataSource,
    private readonly connection: RabbitMQConnection,
    private readonly consumer: RabbitMQConsumer,
    private readonly config: ConfigService,
  ) {
    this.removeDisconnectListener = this.connection.onDisconnect(() => {
      this.started = false;
      void this.start();
    });
  }

  onModuleInit(): void {
    if (
      this.config.get<string>('AUCTION_SETTLEMENT_CONSUMER_ENABLED') === 'false'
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
      const topology = CONSUMER_TOPOLOGY.filter(
        (item) => item.queue === CONSUMER_NAME,
      );
      const channel = await this.connection.createChannel();
      try {
        await declareTopology(channel, topology);
      } finally {
        await channel.close().catch(() => undefined);
      }
      await this.consumer.consume({
        queue: CONSUMER_NAME,
        retryProfile: topology[0].retryProfile,
        prefetch: loadRabbitMQConfig().prefetch,
        handler: (envelope) => this.handleEnvelope(envelope),
      });
      this.started = true;
      this.logger.log(`Settlement consumer listening on ${CONSUMER_NAME}.`);
    } catch (error) {
      this.logger.warn(
        `Settlement consumer is not ready: ${(error as Error).message}`,
      );
    }
  }

  async handleEnvelope(envelope: EventEnvelope): Promise<'ack'> {
    await this.db.transaction(async (manager) => {
      const claimed = await manager.query(
        `INSERT INTO processed_messages (message_id, consumer_name)
         VALUES ($1,$2) ON CONFLICT (message_id, consumer_name) DO NOTHING
         RETURNING id`,
        [envelope.eventId, CONSUMER_NAME],
      );
      if (claimed.length === 0) return;

      const payload = envelope.payload as Record<string, unknown>;
      if (envelope.eventType === 'OrderCreated') {
        const source = payload.source as
          { type?: string; auctionId?: string } | undefined;
        if (source?.type !== 'AUCTION' || !source.auctionId) return;
        await manager.query(
          `UPDATE auction_settlements
           SET order_id=$2, status='AWAITING_PAYMENT', updated_at=NOW()
           WHERE auction_id=$1 AND status='AWAITING_ORDER'
             AND payment_deadline > NOW()`,
          [source.auctionId, payload.orderId],
        );
      } else if (envelope.eventType === 'OrderPaid') {
        await manager.query(
          `UPDATE auction_settlements
           SET status='PAID', paid_at=$2, updated_at=NOW()
           WHERE order_id=$1 AND status='AWAITING_PAYMENT'`,
          [payload.orderId, payload.paidAt],
        );
      }
    });
    return 'ack';
  }
}
