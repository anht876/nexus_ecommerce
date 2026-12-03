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

const INVENTORY_EVENT_TYPES = {
  InventoryReleaseRequested: 'InventoryReleaseRequested',
  InventoryCommitRequested: 'InventoryCommitRequested',
  'commerce.inventory.release_requested': 'InventoryReleaseRequested',
  'commerce.inventory.commit_requested': 'InventoryCommitRequested',
} as const;

type InventoryRequestEvent =
  (typeof INVENTORY_EVENT_TYPES)[keyof typeof INVENTORY_EVENT_TYPES];

interface InventoryOutboxRow {
  id: string;
  aggregate_id: string;
  event_type: keyof typeof INVENTORY_EVENT_TYPES;
  payload: Record<string, unknown>;
}

@Injectable()
export class CommerceInventoryOutboxRelayService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    CommerceInventoryOutboxRelayService.name,
  );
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
    if (this.config.get<string>('COMMERCE_EVENT_OUTBOX_ENABLED') === 'false') {
      return;
    }
    const interval = Number(
      this.config.get<string>('COMMERCE_EVENT_OUTBOX_INTERVAL_MS') ?? 1000,
    );
    this.timer = setInterval(() => void this.flush(), Math.max(250, interval));
    void this.flush();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async flush(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const rows = (await this.db.query(
        `SELECT id, aggregate_id, event_type, payload
         FROM commerce.outbox_events
         WHERE event_type IN (
           'InventoryReleaseRequested',
           'InventoryCommitRequested',
           'commerce.inventory.release_requested',
           'commerce.inventory.commit_requested'
         )
           AND payload->>'inventoryRequestPublishedAt' IS NULL
         ORDER BY occurred_at, id
         LIMIT 50`,
      )) as InventoryOutboxRow[];
      for (const row of rows) await this.publishOne(row);
    } catch (error) {
      this.logger.warn(
        `Commerce inventory outbox relay failed: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async publishOne(row: InventoryOutboxRow): Promise<void> {
    await this.db.transaction(async (manager) => {
      const locked = (await manager.query(
        `SELECT id, aggregate_id, event_type, payload
         FROM commerce.outbox_events
         WHERE id = $1
           AND event_type IN (
             'InventoryReleaseRequested',
             'InventoryCommitRequested',
             'commerce.inventory.release_requested',
             'commerce.inventory.commit_requested'
           )
           AND payload->>'inventoryRequestPublishedAt' IS NULL
         FOR UPDATE SKIP LOCKED`,
        [row.id],
      )) as InventoryOutboxRow[];
      if (!locked.length) return;

      const event = locked[0];
      const eventType = INVENTORY_EVENT_TYPES[event.event_type];
      const definition = defaultEventRegistry.get(eventType, 1);
      if (!definition || definition.stub) {
        throw new Error('EVENT_CONTRACT_UNAVAILABLE');
      }
      const envelope = defaultEventRegistry.parseEvent(
        buildEventEnvelope({
          eventId: event.id,
          eventType,
          eventVersion: 1,
          producer: 'commerce-service',
          traceId: event.id,
          payload: event.payload,
        }),
      );
      await this.publisher.publish(
        this.exchange,
        buildRoutingKey(producerDomain('commerce-service'), eventType),
        Buffer.from(JSON.stringify(envelope), 'utf8'),
      );
      await manager.query(
        `UPDATE commerce.outbox_events
         SET payload = payload || jsonb_build_object(
           'inventoryRequestPublishedAt', NOW()::text
         )
         WHERE id = $1`,
        [event.id],
      );
    });
  }
}
