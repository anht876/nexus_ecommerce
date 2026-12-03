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
import { ReputationService } from './reputation.service.js';

const QUEUE = 'identity-service.events';

@Injectable()
export class AuctionPaymentTimeoutConsumer
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AuctionPaymentTimeoutConsumer.name);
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
      this.config.get<string>('IDENTITY_AUCTION_CONSUMER_ENABLED') === 'false'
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
      this.logger.log(`Auction timeout consumer listening on ${QUEUE}.`);
    } catch (error) {
      this.logger.warn(
        `Auction timeout consumer is not ready: ${(error as Error).message}`,
      );
    }
  }

  async handleEnvelope(envelope: EventEnvelope): Promise<'ack'> {
    const payload = envelope.payload as Record<string, unknown>;
    if (
      envelope.eventType !== 'AuctionPaymentTimeout' ||
      typeof payload.winnerId !== 'string' ||
      typeof payload.settlementId !== 'string' ||
      typeof payload.penaltyScore !== 'number' ||
      payload.penaltyScore !== 10
    ) {
      throw new Error('AUCTION_PAYMENT_TIMEOUT_CONTRACT_INVALID');
    }
    await this.reputation.applyAuctionPaymentTimeout(
      payload.winnerId,
      payload.settlementId,
      payload.penaltyScore,
    );
    await this.db.query(
      `INSERT INTO processed_messages (message_id,consumer_name)
       VALUES ($1,$2) ON CONFLICT (message_id,consumer_name) DO NOTHING`,
      [envelope.eventId, QUEUE],
    );
    return 'ack';
  }
}
