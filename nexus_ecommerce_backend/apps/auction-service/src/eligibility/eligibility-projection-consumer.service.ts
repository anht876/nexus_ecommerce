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
import { DataSource, type EntityManager } from 'typeorm';

const CONSUMER_NAME = 'auction-service.eligibility';
const DEFAULTS = { enforcement: true, bid: 40, sell: 50 };

@Injectable()
export class EligibilityProjectionConsumerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    EligibilityProjectionConsumerService.name,
  );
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
    if (this.config.get<string>('ELIGIBILITY_CONSUMER_ENABLED') === 'false')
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
      const cfg = loadRabbitMQConfig();
      await this.consumer.consume({
        queue: CONSUMER_NAME,
        retryProfile: topology[0].retryProfile,
        prefetch: cfg.prefetch,
        handler: (envelope) => this.handleEnvelope(envelope),
      });
      this.started = true;
      this.logger.log(
        `Eligibility projection consumer listening on ${CONSUMER_NAME}.`,
      );
    } catch (error) {
      this.logger.warn(
        `Eligibility projection consumer is not ready: ${(error as Error).message}`,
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
      const eventAt = envelope.timestamp;
      switch (envelope.eventType) {
        case 'ReputationScoreUpdated':
          await this.applyReputation(manager, payload, eventAt);
          break;
        case 'TrustLevelChanged':
          await this.applyTrustLevel(manager, payload, eventAt);
          break;
        case 'ReputationPenaltyApplied':
          await this.applyPenalty(manager, payload, eventAt);
          break;
        case 'UserUpdated':
          await this.applyAccount(manager, payload, eventAt);
          break;
        case 'UserDeleted':
          await this.applyAccount(
            manager,
            { userId: payload.userId, status: 'DELETED' },
            eventAt,
          );
          break;
        case 'SystemConfigUpdated':
          await this.applyPolicy(manager, payload, eventAt);
          break;
      }
    });
    return 'ack';
  }

  private async applyReputation(
    manager: EntityManager,
    payload: Record<string, unknown>,
    eventAt: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO auction_eligibility_projection
         (user_id, reputation_score, trust_level, enforcement_enabled,
          min_reputation_to_bid, min_reputation_to_sell, last_reputation_event_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id) DO UPDATE SET
         reputation_score=EXCLUDED.reputation_score,
         trust_level=EXCLUDED.trust_level,
         last_reputation_event_at=EXCLUDED.last_reputation_event_at,
         updated_at=NOW()
       WHERE auction_eligibility_projection.last_reputation_event_at IS NULL
          OR auction_eligibility_projection.last_reputation_event_at <= EXCLUDED.last_reputation_event_at`,
      [
        payload.userId,
        payload.score,
        payload.trustLevel,
        this.enforcementEnabled(),
        this.threshold('MIN_REPUTATION_TO_BID', DEFAULTS.bid),
        this.threshold('MIN_REPUTATION_TO_SELL', DEFAULTS.sell),
        eventAt,
      ],
    );
  }

  private async applyTrustLevel(
    manager: EntityManager,
    payload: Record<string, unknown>,
    eventAt: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO auction_eligibility_projection
         (user_id, reputation_score, trust_level, enforcement_enabled,
          min_reputation_to_bid, min_reputation_to_sell, last_reputation_event_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id) DO UPDATE SET
         reputation_score=EXCLUDED.reputation_score,
         trust_level=EXCLUDED.trust_level,
         last_reputation_event_at=EXCLUDED.last_reputation_event_at,
         updated_at=NOW()
       WHERE auction_eligibility_projection.last_reputation_event_at IS NULL
          OR auction_eligibility_projection.last_reputation_event_at <= EXCLUDED.last_reputation_event_at`,
      [
        payload.userId,
        payload.score,
        payload.trustLevel,
        this.enforcementEnabled(),
        this.threshold('MIN_REPUTATION_TO_BID', DEFAULTS.bid),
        this.threshold('MIN_REPUTATION_TO_SELL', DEFAULTS.sell),
        eventAt,
      ],
    );
  }

  private async applyPenalty(
    manager: EntityManager,
    payload: Record<string, unknown>,
    eventAt: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO auction_eligibility_penalties
         (penalty_id, user_id, restricted_actions, restriction_until, event_at)
       VALUES ($1,$2,$3::jsonb,$4,$5)
       ON CONFLICT (penalty_id) DO UPDATE SET
         restricted_actions=EXCLUDED.restricted_actions,
         restriction_until=EXCLUDED.restriction_until,
         event_at=EXCLUDED.event_at
       WHERE auction_eligibility_penalties.event_at <= EXCLUDED.event_at`,
      [
        payload.penaltyId,
        payload.userId,
        JSON.stringify(payload.restrictedActions),
        payload.restrictionUntil ?? null,
        eventAt,
      ],
    );
  }

  private async applyAccount(
    manager: EntityManager,
    payload: Record<string, unknown>,
    eventAt: string,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO auction_eligibility_projection
         (user_id, account_status, enforcement_enabled, min_reputation_to_bid,
          min_reputation_to_sell, last_account_event_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id) DO UPDATE SET
         account_status=EXCLUDED.account_status,
         last_account_event_at=EXCLUDED.last_account_event_at,
         updated_at=NOW()
       WHERE auction_eligibility_projection.last_account_event_at IS NULL
          OR auction_eligibility_projection.last_account_event_at <= EXCLUDED.last_account_event_at`,
      [
        payload.userId,
        payload.status,
        this.enforcementEnabled(),
        this.threshold('MIN_REPUTATION_TO_BID', DEFAULTS.bid),
        this.threshold('MIN_REPUTATION_TO_SELL', DEFAULTS.sell),
        eventAt,
      ],
    );
  }

  private async applyPolicy(
    manager: EntityManager,
    payload: Record<string, unknown>,
    eventAt: string,
  ): Promise<void> {
    const key = payload.key;
    if (
      key !== 'FEATURE_REPUTATION_ENFORCEMENT' &&
      key !== 'MIN_REPUTATION_TO_BID' &&
      key !== 'MIN_REPUTATION_TO_SELL'
    )
      return;

    const value = this.normalizePolicyValue(key, payload.configValue);
    const updated = await manager.query(
      `INSERT INTO auction_eligibility_policy (config_key, config_value, event_at)
       VALUES ($1,$2::jsonb,$3)
       ON CONFLICT (config_key) DO UPDATE SET
         config_value=EXCLUDED.config_value,
         event_at=EXCLUDED.event_at,
         updated_at=NOW()
       WHERE auction_eligibility_policy.event_at <= EXCLUDED.event_at
       RETURNING config_key`,
      [key, JSON.stringify(value), eventAt],
    );
    if (updated.length === 0) return;
    this.logger.log(`Auction eligibility policy updated key=${key}.`);
  }

  private normalizePolicyValue(key: string, value: unknown): boolean | number {
    if (key === 'FEATURE_REPUTATION_ENFORCEMENT') {
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string' && /^(true|false)$/i.test(value))
        return value.toLowerCase() === 'true';
      throw new Error('INVALID_REPUTATION_ENFORCEMENT_CONFIG');
    }
    const threshold = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(threshold))
      throw new Error(`INVALID_REPUTATION_THRESHOLD_CONFIG:${key}`);
    return threshold;
  }

  private enforcementEnabled(): boolean {
    return (
      this.config.get<string>('FEATURE_REPUTATION_ENFORCEMENT') !== 'false'
    );
  }

  private threshold(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key) ?? fallback);
    return Number.isFinite(value) ? value : fallback;
  }
}
