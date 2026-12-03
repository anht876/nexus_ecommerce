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

export interface OutboxRelayResult {
  processed: number;
  succeeded: number;
  failed: number;
}

interface OutboxRow {
  id: string;
  aggregate_id: string;
  event_type: string;
  event_version: number;
  payload: Record<string, unknown>;
  retry_count: number;
  aggregate_sequence: number | null;
}

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private timer?: NodeJS.Timeout;
  private isProcessing = false;
  private readonly exchange: string;

  constructor(
    private readonly db: DataSource,
    private readonly publisher: RabbitMQPublisher,
    private readonly config: ConfigService,
  ) {
    this.exchange =
      this.config.get<string>('RABBITMQ_EXCHANGE') || 'nexus.events';
  }

  public onModuleInit(): void {
    const isEnabled = this.config.get<string>('ENABLE_OUTBOX_RELAY') === 'true';
    const intervalMs = Number(
      this.config.get<string>('OUTBOX_RELAY_INTERVAL_MS') || '5000',
    );

    if (isEnabled) {
      this.logger.log(
        `Starting background Outbox Relay Worker (interval: ${intervalMs}ms)`,
      );
      this.timer = setInterval(() => {
        void this.safeRelayBatch();
      }, intervalMs);
    }
  }

  public onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private async safeRelayBatch(): Promise<void> {
    if (this.isProcessing) {
      return;
    }
    this.isProcessing = true;
    try {
      await this.relayBatch();
    } catch (err) {
      this.logger.error(
        `Error during background outbox relay: ${(err as Error).message}`,
      );
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Processes a single batch of PENDING/FAILED outbox records using `FOR UPDATE SKIP LOCKED`.
   * Multiple instances can safely invoke this concurrently without duplicate emissions.
   */
  public async relayBatch(
    batchSize = 20,
    maxRetries = 5,
  ): Promise<OutboxRelayResult> {
    let succeeded = 0;
    let failed = 0;

    const rows = (await this.db.query(
      `SELECT o.id, o.aggregate_id, o.event_type, o.event_version, o.payload,
              o.retry_count, o.aggregate_sequence
       FROM outbox o
       WHERE o.status IN ('PENDING', 'FAILED') AND o.retry_count < $1
         AND (o.aggregate_sequence IS NULL OR NOT EXISTS (
           SELECT 1 FROM outbox prior
           WHERE prior.aggregate_id=o.aggregate_id
             AND prior.aggregate_sequence IS NOT NULL
             AND prior.aggregate_sequence < o.aggregate_sequence
             AND prior.status <> 'PUBLISHED'
         ))
       ORDER BY o.created_at ASC, o.aggregate_id ASC,
                o.aggregate_sequence ASC NULLS FIRST, o.id ASC
       LIMIT $2`,
      [maxRetries, batchSize],
    )) as OutboxRow[];

    if (rows.length === 0) {
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    for (const row of rows) {
      try {
        const didPublish = await this.db.transaction(async (manager) => {
          const locked = (await manager.query(
            `SELECT id, aggregate_id, event_type, event_version, payload,
                    retry_count, aggregate_sequence
             FROM outbox WHERE id = $1 AND status IN ('PENDING','FAILED')
             FOR UPDATE SKIP LOCKED`,
            [row.id],
          )) as OutboxRow[];
          if (locked.length === 0) return false;
          const claimed = locked[0];
          const definition = defaultEventRegistry.get(
            claimed.event_type,
            claimed.event_version,
          );
          if (!definition || definition.stub === true) {
            throw new Error('EVENT_CONTRACT_UNAVAILABLE');
          }
          const envelope = buildEventEnvelope({
            eventId: claimed.id,
            eventType: claimed.event_type,
            eventVersion: claimed.event_version,
            producer: 'auction-service',
            traceId: claimed.id,
            payload: claimed.payload,
          });
          const validated = defaultEventRegistry.parseEvent(envelope);
          await this.publisher.publish(
            this.exchange,
            buildRoutingKey(
              producerDomain('auction-service'),
              claimed.event_type,
            ),
            Buffer.from(JSON.stringify(validated), 'utf8'),
          );
          await manager.query(
            `UPDATE outbox SET status='PUBLISHED', published_at=NOW(), last_error=NULL WHERE id=$1`,
            [claimed.id],
          );
          return true;
        });
        if (didPublish) succeeded++;
      } catch (error) {
        const errorMessage = (error as Error).name || 'OUTBOX_PUBLISH_FAILED';
        await this.db.query(
          `UPDATE outbox SET status='FAILED', retry_count=retry_count+1, last_error=$2 WHERE id=$1 AND status <> 'PUBLISHED'`,
          [row.id, errorMessage.slice(0, 200)],
        );
        this.logger.warn(
          `Outbox publish failed id=${row.id} eventType=${row.event_type} reason=${errorMessage}`,
        );
        failed++;
      }
    }

    return {
      processed: rows.length,
      succeeded,
      failed,
    };
  }
}
