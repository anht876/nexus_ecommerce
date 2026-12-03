import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  buildEventEnvelope,
  buildRoutingKey,
  defaultEventRegistry,
  producerDomain,
} from '@nexus/event-bus';
import { RabbitMQPublisher } from '@nexus/rabbitmq';

@Injectable()
export class FulfillmentOutboxPublisherService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(FulfillmentOutboxPublisherService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly exchange: string;

  constructor(
    private readonly db: DataSource,
    private readonly publisher: RabbitMQPublisher,
    config: ConfigService,
  ) {
    this.exchange = config.get<string>('RABBITMQ_EXCHANGE') || 'nexus.events';
  }

  onModuleInit(): void {
    if (process.env.ENABLE_OUTBOX_RELAY !== 'false') {
      const interval = Number(process.env.OUTBOX_RELAY_INTERVAL_MS || 5000);
      this.timer = setInterval(() => void this.safeRun(), interval);
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(
    batchSize = 50,
  ): Promise<{ processed: number; published: number; failed: number }> {
    if (this.running) return { processed: 0, published: 0, failed: 0 };
    this.running = true;
    try {
      return await this.db.transaction(async (manager) => {
        const rows = (await manager.query(
          `SELECT id, event_id AS "eventId", aggregate_id AS "aggregateId", event_type AS "eventType",
                  payload, occurred_at AS "occurredAt"
           FROM fulfillment.outbox_events
           WHERE published_at IS NULL
           ORDER BY occurred_at, id
           LIMIT $1
           FOR UPDATE SKIP LOCKED`,
          [batchSize],
        )) as Array<Record<string, unknown>>;
        let published = 0;
        let failed = 0;
        for (const row of rows) {
          try {
            const definition = defaultEventRegistry.get(
              String(row.eventType),
              1,
            );
            if (!definition) throw new Error('EVENT_CONTRACT_UNAVAILABLE');
            if (definition.stub)
              throw new Error('EVENT_CONTRACT_NOT_FINALIZED');
            const envelope = buildEventEnvelope({
              eventType: String(row.eventType),
              eventVersion: 1,
              producer: 'fulfillment-service',
              eventId: String(row.eventId),
              traceId: String(row.eventId),
              timestamp: new Date(String(row.occurredAt)).toISOString(),
              payload: row.payload,
            });
            await this.publisher.publish(
              this.exchange,
              buildRoutingKey(
                producerDomain('fulfillment-service'),
                String(row.eventType),
              ),
              Buffer.from(JSON.stringify(envelope), 'utf8'),
            );
            await manager.query(
              `UPDATE fulfillment.outbox_events SET published_at = NOW(), attempts = attempts + 1, last_error = NULL WHERE id = $1 AND published_at IS NULL`,
              [row.id],
            );
            published += 1;
          } catch (error) {
            failed += 1;
            await manager.query(
              `UPDATE fulfillment.outbox_events SET attempts = attempts + 1, last_error = $2 WHERE id = $1 AND published_at IS NULL`,
              [row.id, (error as Error).message.slice(0, 2000)],
            );
            this.logger.warn(
              `Fulfillment outbox publish failed: ${(error as Error).message}`,
            );
          }
        }
        return { processed: rows.length, published, failed };
      });
    } finally {
      this.running = false;
    }
  }

  private async safeRun(): Promise<void> {
    try {
      await this.runOnce();
    } catch (error) {
      this.logger.warn(
        `Fulfillment outbox tick failed: ${(error as Error).message}`,
      );
    }
  }
}
