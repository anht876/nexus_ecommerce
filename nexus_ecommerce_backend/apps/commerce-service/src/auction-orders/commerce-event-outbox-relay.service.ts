import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildEventEnvelope,
  buildRoutingKey,
  defaultEventRegistry,
  producerDomain,
} from '@nexus/event-bus';
import { RabbitMQPublisher } from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';

interface EventOutboxRow {
  id: string;
  aggregate_id: string;
  event_type: string;
  event_version: number;
  payload: Record<string, unknown>;
  attempts: number;
}

@Injectable()
export class CommerceEventOutboxRelayService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(CommerceEventOutboxRelayService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly exchange: string;

  constructor(
    private readonly db: DataSource,
    private readonly publisher: RabbitMQPublisher,
    private readonly config: ConfigService,
  ) {
    this.exchange = config.get<string>('RABBITMQ_EXCHANGE') ?? 'nexus.events';
  }

  onModuleInit(): void {
    if (this.config.get<string>('COMMERCE_EVENT_OUTBOX_ENABLED') === 'false')
      return;
    const interval = Number(
      this.config.get<string>('COMMERCE_EVENT_OUTBOX_INTERVAL_MS') ?? 1000,
    );
    this.timer = setInterval(() => void this.relayBatch(), interval);
    void this.relayBatch();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async relayBatch(batchSize = 50): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const rows = (await this.db.query(
        `SELECT id, aggregate_id, event_type, event_version, payload, attempts
         FROM commerce.event_outbox WHERE status IN ('PENDING','FAILED')
           AND attempts < 10 ORDER BY occurred_at,id LIMIT $1`,
        [batchSize],
      )) as EventOutboxRow[];
      for (const row of rows) await this.publishOne(row);
    } catch (error) {
      this.logger.error(
        `Commerce event outbox batch failed: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async publishOne(row: EventOutboxRow): Promise<void> {
    try {
      const didPublish = await this.db.transaction(async (manager) => {
        const locked = (await manager.query(
          `SELECT id, aggregate_id, event_type, event_version, payload, attempts
           FROM commerce.event_outbox WHERE id=$1 AND status IN ('PENDING','FAILED')
           FOR UPDATE SKIP LOCKED`,
          [row.id],
        )) as EventOutboxRow[];
        if (!locked.length) return false;
        const event = locked[0];
        const definition = defaultEventRegistry.get(
          event.event_type,
          event.event_version,
        );
        if (!definition || definition.stub) {
          throw new Error('EVENT_CONTRACT_UNAVAILABLE');
        }
        const envelope = defaultEventRegistry.parseEvent(
          buildEventEnvelope({
            eventId: event.id,
            eventType: event.event_type,
            eventVersion: event.event_version,
            producer: 'commerce-service',
            traceId: event.id,
            payload: event.payload,
          }),
        );
        await this.publisher.publish(
          this.exchange,
          buildRoutingKey(producerDomain('commerce-service'), event.event_type),
          Buffer.from(JSON.stringify(envelope), 'utf8'),
        );
        await manager.query(
          `UPDATE commerce.event_outbox SET status='PUBLISHED',published_at=NOW(),last_error=NULL WHERE id=$1`,
          [event.id],
        );
        return true;
      });
      if (!didPublish) return;
    } catch (error) {
      await this.db.query(
        `UPDATE commerce.event_outbox SET status='FAILED',attempts=attempts+1,last_error=$2
         WHERE id=$1 AND status <> 'PUBLISHED'`,
        [row.id, (error as Error).name.slice(0, 200)],
      );
      this.logger.warn(
        `Commerce event publish failed id=${row.id} eventType=${row.event_type}.`,
      );
    }
  }
}
