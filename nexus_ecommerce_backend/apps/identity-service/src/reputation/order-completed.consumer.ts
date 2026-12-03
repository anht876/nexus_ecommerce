import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import {
  CONSUMER_TOPOLOGY,
  RabbitMQConnection,
  RabbitMQConsumer,
  declareTopology,
  loadRabbitMQConfig,
} from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { ReputationService } from './reputation.service.js';

const QUEUE = 'identity-service.order-completed';

@Injectable()
export class OrderCompletedConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderCompletedConsumer.name);
  private started = false;
  private retryTimer?: NodeJS.Timeout;
  private readonly removeDisconnectListener: () => void;

  constructor(
    private readonly db: DataSource,
    private readonly connection: RabbitMQConnection,
    private readonly consumer: RabbitMQConsumer,
    private readonly reputation: ReputationService,
    private readonly config: ConfigService,
  ) {
    this.removeDisconnectListener = connection.onDisconnect(() => {
      this.started = false;
      void this.start();
    });
  }

  onModuleInit(): void {
    if (
      this.config.get<string>('IDENTITY_ORDER_COMPLETED_CONSUMER_ENABLED') ===
      'false'
    ) {
      return;
    }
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
      this.logger.log(`Order completion consumer listening on ${QUEUE}.`);
    } catch (error) {
      this.logger.warn(
        `Order completion consumer is not ready: ${(error as Error).message}`,
      );
    }
  }

  async handleEnvelope(envelope: EventEnvelope): Promise<'ack'> {
    if (envelope.eventType !== 'OrderCompleted') {
      throw new Error('ORDER_COMPLETED_CONTRACT_INVALID');
    }
    const payload = envelope.payload as Record<string, unknown>;
    if (
      typeof payload.orderId !== 'string' ||
      typeof payload.buyerId !== 'string' ||
      typeof payload.sellerId !== 'string' ||
      typeof payload.completedAt !== 'string'
    ) {
      throw new Error('ORDER_COMPLETED_CONTRACT_INVALID');
    }

    await this.db.transaction(async (manager) => {
      const inserted = await manager.query(
        `INSERT INTO processed_messages (message_id, consumer_name)
         VALUES ($1, $2)
         ON CONFLICT (message_id, consumer_name) DO NOTHING
         RETURNING id`,
        [envelope.eventId, QUEUE],
      );
      if (!inserted.length) return;
      await manager.query(
        `INSERT INTO reputation_transactions (
           id, transaction_type, transaction_id, buyer_user_id, seller_user_id,
           outcome, completed_at, source_event_id
         ) VALUES ($1, 'ORDER', $2, $3, $4, 'COMPLETED', $5, $6)
         ON CONFLICT (transaction_type, transaction_id) DO UPDATE SET
           buyer_user_id = EXCLUDED.buyer_user_id,
           seller_user_id = EXCLUDED.seller_user_id,
           outcome = EXCLUDED.outcome,
           completed_at = EXCLUDED.completed_at,
           source_event_id = EXCLUDED.source_event_id`,
        [
          randomUUID(),
          payload.orderId,
          payload.buyerId,
          payload.sellerId,
          payload.completedAt,
          envelope.eventId,
        ],
      );
      await this.reputation.recalculateForTransaction(
        payload.buyerId,
        manager,
        payload.orderId,
      );
      await this.reputation.recalculateForTransaction(
        payload.sellerId,
        manager,
        payload.orderId,
      );
    });
    return 'ack';
  }
}
