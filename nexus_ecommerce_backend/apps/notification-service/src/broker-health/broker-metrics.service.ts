import { Injectable } from '@nestjs/common';
import type { BrokerHealthMetrics, QueueDepth } from '@nexus/rabbitmq';

/**
 * In-process operational metrics (NEB-77): DLQ depth, retry counters and broker
 * outage duration.
 *
 * Deliberately dependency-free: no Prometheus client is added to the project,
 * the snapshot is plain JSON served by the admin health endpoint and printed by
 * the DLQ CLI. Counters live in memory and reset on restart — the DURABLE record
 * of an outage is `broker_health_state` plus the two broker-health events, not
 * these counters.
 *
 * Every timestamp in a snapshot is ISO 8601 UTC with a `Z` suffix, matching the
 * event envelope convention.
 */

export interface DlqMetrics {
  readonly queues: QueueDepth[];
  /** Sum over the queues that could be measured; null when none could. */
  readonly totalDepth: number | null;
  readonly measuredAt: string | null;
}

export interface RetryMetrics {
  readonly outboxPublished: number;
  readonly outboxTransientFailures: number;
  readonly outboxPermanentFailures: number;
  readonly outboxPending: number | null;
  readonly relayPassesPausedByBroker: number;
  readonly dispatchRetries: number;
  readonly dispatchOutcomes: Readonly<Record<string, number>>;
  readonly staleAttemptsReclaimed: number;
  readonly schedulerRuns: number;
}

export interface BrokerRecoveryMetrics {
  readonly outages: number;
  readonly recoveries: number;
  readonly totalOutageMs: number;
  readonly lastOutageMs: number | null;
  readonly currentOutageMs: number;
  readonly probesDuringCurrentOutage: number;
  readonly topologyRedeclares: number;
  readonly consumerResubscribes: number;
}

export interface BrokerMetricsSnapshot {
  readonly generatedAt: string;
  readonly broker: BrokerHealthMetrics | null;
  readonly recovery: BrokerRecoveryMetrics;
  readonly dlq: DlqMetrics;
  readonly retries: RetryMetrics;
}

function iso(epochMs: number | null): string | null {
  return epochMs === null ? null : new Date(epochMs).toISOString();
}

@Injectable()
export class BrokerMetricsService {
  private health: BrokerHealthMetrics | null = null;
  private dlqQueues: QueueDepth[] = [];
  private dlqMeasuredAt: number | null = null;

  private outboxPublished = 0;
  private outboxTransientFailures = 0;
  private outboxPermanentFailures = 0;
  private outboxPending: number | null = null;
  private relayPassesPausedByBroker = 0;

  private dispatchRetries = 0;
  private readonly dispatchOutcomes = new Map<string, number>();
  private staleAttemptsReclaimed = 0;
  private schedulerRuns = 0;

  private outages = 0;
  private recoveries = 0;
  private totalOutageMs = 0;
  private lastOutageMs: number | null = null;
  private topologyRedeclares = 0;
  private consumerResubscribes = 0;

  setBrokerHealth(metrics: BrokerHealthMetrics): void {
    this.health = metrics;
  }

  recordOutageStarted(): void {
    this.outages += 1;
  }

  recordRecovery(outageMs: number): void {
    this.recoveries += 1;
    this.totalOutageMs += Math.max(0, outageMs);
    this.lastOutageMs = Math.max(0, outageMs);
  }

  recordTopologyRedeclare(): void {
    this.topologyRedeclares += 1;
  }

  recordConsumerResubscribe(): void {
    this.consumerResubscribes += 1;
  }

  setDlqDepths(depths: readonly QueueDepth[], measuredAt = Date.now()): void {
    this.dlqQueues = [...depths];
    this.dlqMeasuredAt = measuredAt;
  }

  recordOutboxPublished(): void {
    this.outboxPublished += 1;
  }

  recordOutboxTransientFailure(): void {
    this.outboxTransientFailures += 1;
  }

  recordOutboxPermanentFailure(): void {
    this.outboxPermanentFailures += 1;
  }

  setOutboxPending(count: number | null): void {
    this.outboxPending = count;
  }

  recordRelayPausedByBroker(): void {
    this.relayPassesPausedByBroker += 1;
  }

  recordDispatchRetry(outcome: string): void {
    this.dispatchRetries += 1;
    this.dispatchOutcomes.set(
      outcome,
      (this.dispatchOutcomes.get(outcome) ?? 0) + 1,
    );
  }

  recordStaleAttemptsReclaimed(count: number): void {
    if (count > 0) this.staleAttemptsReclaimed += count;
  }

  recordSchedulerRun(): void {
    this.schedulerRuns += 1;
  }

  snapshot(now = Date.now()): BrokerMetricsSnapshot {
    const measurable = this.dlqQueues.filter(
      (queue) => queue.messageCount !== null,
    );
    return {
      generatedAt: new Date(now).toISOString(),
      broker: this.health,
      recovery: {
        outages: this.outages,
        recoveries: this.recoveries,
        totalOutageMs: this.totalOutageMs,
        lastOutageMs: this.lastOutageMs,
        currentOutageMs: this.health?.currentOutageMs ?? 0,
        probesDuringCurrentOutage: this.health?.probesDuringOutage ?? 0,
        topologyRedeclares: this.topologyRedeclares,
        consumerResubscribes: this.consumerResubscribes,
      },
      dlq: {
        queues: this.dlqQueues.map((queue) => ({ ...queue })),
        totalDepth:
          measurable.length > 0
            ? measurable.reduce(
                (sum, queue) => sum + (queue.messageCount ?? 0),
                0,
              )
            : null,
        measuredAt: iso(this.dlqMeasuredAt),
      },
      retries: {
        outboxPublished: this.outboxPublished,
        outboxTransientFailures: this.outboxTransientFailures,
        outboxPermanentFailures: this.outboxPermanentFailures,
        outboxPending: this.outboxPending,
        relayPassesPausedByBroker: this.relayPassesPausedByBroker,
        dispatchRetries: this.dispatchRetries,
        dispatchOutcomes: Object.fromEntries(this.dispatchOutcomes),
        staleAttemptsReclaimed: this.staleAttemptsReclaimed,
        schedulerRuns: this.schedulerRuns,
      },
    };
  }
}
