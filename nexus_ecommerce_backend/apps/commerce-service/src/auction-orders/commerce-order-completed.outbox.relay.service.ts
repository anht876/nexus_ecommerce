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

interface CompletionRow {
  id: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
}

@Injectable()
export class CommerceOrderCompletedOutboxRelayService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    CommerceOrderCompletedOutboxRelayService.name,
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
    if (
      this.config.get<string>('COMMERCE_ORDER_COMPLETED_OUTBOX_ENABLED') ===
      'false'
    )
      return;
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
        `SELECT id, aggregate_id, payload
         FROM commerce.outbox_events
         WHERE event_type = 'commerce.order.status_updated'
           AND payload->>'status' = 'COMPLETED'
           AND payload->>'orderCompletedPublishedAt' IS NULL
           AND payload->>'buyerId' IS NOT NULL
         ORDER BY occurred_at, id
         LIMIT 50`,
      )) as CompletionRow[];
      for (const row of rows) await this.publishOne(row);
    } catch (error) {
      this.logger.warn(
        `Order completion relay failed: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async publishOne(row: CompletionRow): Promise<void> {
    await this.db.transaction(async (manager) => {
      const locked = (await manager.query(
        `SELECT id, aggregate_id, payload
         FROM commerce.outbox_events
         WHERE id = $1
           AND event_type = 'commerce.order.status_updated'
           AND payload->>'status' = 'COMPLETED'
           AND payload->>'orderCompletedPublishedAt' IS NULL
           AND payload->>'buyerId' IS NOT NULL
         FOR UPDATE SKIP LOCKED`,
        [row.id],
      )) as CompletionRow[];
      if (!locked.length) return;

      const orderId = locked[0].aggregate_id;
      const orderRows = (await manager.query(
        `SELECT o.buyer_user_id AS "buyerId", oi.seller_id AS "sellerId"
         FROM commerce.orders o
         JOIN commerce.order_items oi ON oi.order_id = o.id
         WHERE o.id = $1 AND oi.seller_id IS NOT NULL
         ORDER BY oi.created_at, oi.id
         LIMIT 1`,
        [orderId],
      )) as Array<{ buyerId: string; sellerId: string }>;
      const order = orderRows[0];
      if (!order) return;

      const definition = defaultEventRegistry.get('OrderCompleted', 1);
      if (!definition || definition.stub)
        throw new Error('EVENT_CONTRACT_UNAVAILABLE');
      const payload = {
        orderId,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        completedAt: new Date().toISOString(),
      };
      const envelope = defaultEventRegistry.parseEvent(
        buildEventEnvelope({
          eventType: 'OrderCompleted',
          eventVersion: 1,
          producer: 'commerce-service',
          payload,
          eventId: row.id,
          traceId: row.id,
        }),
      );
      await this.publisher.publish(
        this.exchange,
        buildRoutingKey(producerDomain('commerce-service'), 'OrderCompleted'),
        Buffer.from(JSON.stringify(envelope), 'utf8'),
      );
      await manager.query(
        `UPDATE commerce.outbox_events
         SET payload = payload || jsonb_build_object('orderCompletedPublishedAt', NOW()::text)
         WHERE id = $1`,
        [row.id],
      );
    });
  }
}
