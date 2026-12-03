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
  SYSTEM_DOMAIN,
} from '@nexus/event-bus';
import { RabbitMQPublisher } from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';

const ELIGIBILITY_EVENTS = [
  'ReputationScoreUpdated',
  'TrustLevelChanged',
  'ReputationPenaltyApplied',
  'UserUpdated',
  'UserDeleted',
  'SystemConfigUpdated',
] as const;
const ELIGIBILITY_POLICY_KEYS = [
  'FEATURE_REPUTATION_ENFORCEMENT',
  'MIN_REPUTATION_TO_BID',
  'MIN_REPUTATION_TO_SELL',
] as const;

interface OutboxRow {
  id: string;
  event_id: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  occurred_at: Date | string;
  attempts: number;
}

export interface IdentityOutboxRelayResult {
  processed: number;
  succeeded: number;
  failed: number;
}

@Injectable()
export class IdentityOutboxRelayService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(IdentityOutboxRelayService.name);
  private timer?: NodeJS.Timeout;
  private isProcessing = false;
  private readonly exchange: string;

  constructor(
    private readonly db: DataSource,
    private readonly publisher: RabbitMQPublisher,
    private readonly config: ConfigService,
  ) {
    this.exchange =
      this.config.get<string>('RABBITMQ_EXCHANGE') ?? 'nexus.events';
  }

  onModuleInit(): void {
    if (this.config.get<string>('IDENTITY_OUTBOX_RELAY_ENABLED') === 'false')
      return;
    const interval = Number(
      this.config.get<string>('OUTBOX_RELAY_INTERVAL_MS') ?? 5000,
    );
    this.timer = setInterval(() => void this.runSafely(), interval);
    void this.runSafely();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSafely(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;
    try {
      await this.relayBatch();
    } catch (error) {
      this.logger.error(
        `Identity outbox relay failed: ${(error as Error).message}`,
      );
    } finally {
      this.isProcessing = false;
    }
  }

  async relayBatch(
    batchSize = 50,
    maxAttempts = 10,
  ): Promise<IdentityOutboxRelayResult> {
    const rows = (await this.db.query(
      `SELECT id, event_id, aggregate_id, payload, occurred_at, attempts
       FROM outbox_events
       WHERE published_at IS NULL AND attempts < $1 AND event_id = ANY($2::text[])
         AND (event_id <> 'SystemConfigUpdated' OR payload->>'key' = ANY($3::text[]))
       ORDER BY occurred_at ASC LIMIT $4`,
      [
        maxAttempts,
        [...ELIGIBILITY_EVENTS],
        [...ELIGIBILITY_POLICY_KEYS],
        batchSize,
      ],
    )) as OutboxRow[];
    let succeeded = 0;
    let failed = 0;

    for (const row of rows) {
      try {
        const published = await this.db.transaction(async (manager) => {
          const locked = (await manager.query(
            `SELECT id, event_id, aggregate_id, payload, occurred_at, attempts
             FROM outbox_events WHERE id=$1 AND published_at IS NULL
             FOR UPDATE SKIP LOCKED`,
            [row.id],
          )) as OutboxRow[];
          const claim = locked[0];
          if (!claim) return false;
          const definition = defaultEventRegistry.get(claim.event_id, 1);
          if (!definition || definition.stub === true)
            throw new Error('EVENT_CONTRACT_UNAVAILABLE');
          const envelope = buildEventEnvelope({
            eventId: claim.id,
            eventType: claim.event_id,
            eventVersion: 1,
            producer: 'identity-service',
            timestamp: new Date(claim.occurred_at).toISOString(),
            traceId: claim.id,
            payload: claim.payload,
          });
          const validated = defaultEventRegistry.parseEvent(
            Buffer.from(JSON.stringify(envelope), 'utf8'),
          );
          const domain =
            claim.event_id === 'SystemConfigUpdated'
              ? SYSTEM_DOMAIN
              : producerDomain('identity-service');
          await this.publisher.publish(
            this.exchange,
            buildRoutingKey(domain, claim.event_id),
            Buffer.from(JSON.stringify(validated), 'utf8'),
          );
          await manager.query(
            `UPDATE outbox_events SET published_at=NOW(), last_error=NULL WHERE id=$1`,
            [claim.id],
          );
          return true;
        });
        if (published) succeeded++;
      } catch (error) {
        const reason = ((error as Error).name || 'OUTBOX_PUBLISH_FAILED').slice(
          0,
          200,
        );
        await this.db.query(
          'UPDATE outbox_events SET attempts=attempts+1, last_error=$2 WHERE id=$1 AND published_at IS NULL',
          [row.id, reason],
        );
        this.logger.warn(
          `Identity outbox publish failed id=${row.id} eventType=${row.event_id} reason=${reason}`,
        );
        failed++;
      }
    }
    return { processed: rows.length, succeeded, failed };
  }
}
