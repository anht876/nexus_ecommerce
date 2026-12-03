import type { BrokerHealthMetrics, QueueDepth } from '@nexus/rabbitmq';
import { describe, expect, it } from 'vitest';
import { BrokerMetricsService } from './broker-metrics.service.js';

const FIXED_NOW = Date.parse('2026-11-07T08:00:00.000Z');

function healthMetrics(
  overrides: Partial<BrokerHealthMetrics> = {},
): BrokerHealthMetrics {
  return {
    state: 'AVAILABLE',
    consecutiveFailures: 0,
    consecutiveSuccesses: 4,
    checksTotal: 10,
    checksFailed: 1,
    outageCount: 1,
    currentOutageMs: 0,
    lastOutageMs: 42000,
    probesDuringOutage: 5,
    lastReason: null,
    lastCheckAt: FIXED_NOW,
    stateChangedAt: FIXED_NOW - 60000,
    nextCheckDelayMs: 30000,
    startedAt: FIXED_NOW - 600000,
    ...overrides,
  };
}

function depth(queue: string, messageCount: number | null): QueueDepth {
  return {
    queue,
    messageCount,
    consumerCount: messageCount === null ? null : 0,
    exists: messageCount !== null,
  };
}

describe('BrokerMetricsService snapshot shape', () => {
  it('starts empty but fully formed', () => {
    const snapshot = new BrokerMetricsService().snapshot(FIXED_NOW);
    expect(snapshot.generatedAt).toBe('2026-11-07T08:00:00.000Z');
    expect(snapshot.broker).toBeNull();
    expect(snapshot.recovery).toEqual({
      outages: 0,
      recoveries: 0,
      totalOutageMs: 0,
      lastOutageMs: null,
      currentOutageMs: 0,
      probesDuringCurrentOutage: 0,
      topologyRedeclares: 0,
      consumerResubscribes: 0,
    });
    expect(snapshot.dlq).toEqual({
      queues: [],
      totalDepth: null,
      measuredAt: null,
    });
    expect(snapshot.retries).toEqual({
      outboxPublished: 0,
      outboxTransientFailures: 0,
      outboxPermanentFailures: 0,
      outboxPending: null,
      relayPassesPausedByBroker: 0,
      dispatchRetries: 0,
      dispatchOutcomes: {},
      staleAttemptsReclaimed: 0,
      schedulerRuns: 0,
    });
  });

  it('is JSON serialisable and uses UTC timestamps ending in Z', () => {
    const metrics = new BrokerMetricsService();
    metrics.setBrokerHealth(healthMetrics());
    metrics.setDlqDepths([depth('a.dlq', 2)], FIXED_NOW);
    const snapshot = metrics.snapshot(FIXED_NOW);

    const roundTripped = JSON.parse(JSON.stringify(snapshot));
    expect(roundTripped).toEqual(snapshot);
    expect(snapshot.generatedAt.endsWith('Z')).toBe(true);
    expect(snapshot.dlq.measuredAt?.endsWith('Z')).toBe(true);
  });

  it('defaults generatedAt and measuredAt to the current clock', () => {
    const metrics = new BrokerMetricsService();
    metrics.setDlqDepths([depth('a.dlq', 1)]);
    const snapshot = metrics.snapshot();
    expect(snapshot.generatedAt.endsWith('Z')).toBe(true);
    expect(snapshot.dlq.measuredAt?.endsWith('Z')).toBe(true);
  });
});

describe('BrokerMetricsService counters', () => {
  it('accumulates outbox and relay counters', () => {
    const metrics = new BrokerMetricsService();
    metrics.recordOutboxPublished();
    metrics.recordOutboxPublished();
    metrics.recordOutboxTransientFailure();
    metrics.recordOutboxPermanentFailure();
    metrics.recordRelayPausedByBroker();
    metrics.setOutboxPending(7);

    const { retries } = metrics.snapshot(FIXED_NOW);
    expect(retries.outboxPublished).toBe(2);
    expect(retries.outboxTransientFailures).toBe(1);
    expect(retries.outboxPermanentFailures).toBe(1);
    expect(retries.relayPassesPausedByBroker).toBe(1);
    expect(retries.outboxPending).toBe(7);
  });

  it('counts dispatch retries in total and per outcome', () => {
    const metrics = new BrokerMetricsService();
    metrics.recordDispatchRetry('SENT');
    metrics.recordDispatchRetry('PENDING_RETRY');
    metrics.recordDispatchRetry('SENT');
    metrics.recordDispatchRetry('RETRY_LIMIT_EXCEEDED');

    const { retries } = metrics.snapshot(FIXED_NOW);
    expect(retries.dispatchRetries).toBe(4);
    expect(retries.dispatchOutcomes).toEqual({
      SENT: 2,
      PENDING_RETRY: 1,
      RETRY_LIMIT_EXCEEDED: 1,
    });
  });

  it('adds reclaimed stale attempts and ignores a zero count', () => {
    const metrics = new BrokerMetricsService();
    metrics.recordStaleAttemptsReclaimed(0);
    expect(metrics.snapshot(FIXED_NOW).retries.staleAttemptsReclaimed).toBe(0);
    metrics.recordStaleAttemptsReclaimed(3);
    metrics.recordStaleAttemptsReclaimed(2);
    expect(metrics.snapshot(FIXED_NOW).retries.staleAttemptsReclaimed).toBe(5);
  });

  it('counts scheduler runs and recovery work', () => {
    const metrics = new BrokerMetricsService();
    metrics.recordSchedulerRun();
    metrics.recordSchedulerRun();
    metrics.recordTopologyRedeclare();
    metrics.recordConsumerResubscribe();
    metrics.recordConsumerResubscribe();

    const snapshot = metrics.snapshot(FIXED_NOW);
    expect(snapshot.retries.schedulerRuns).toBe(2);
    expect(snapshot.recovery.topologyRedeclares).toBe(1);
    expect(snapshot.recovery.consumerResubscribes).toBe(2);
  });

  it('tracks outage count, total and last outage duration', () => {
    const metrics = new BrokerMetricsService();
    metrics.recordOutageStarted();
    metrics.recordRecovery(1000);
    metrics.recordOutageStarted();
    metrics.recordRecovery(2500);

    const { recovery } = metrics.snapshot(FIXED_NOW);
    expect(recovery.outages).toBe(2);
    expect(recovery.recoveries).toBe(2);
    expect(recovery.totalOutageMs).toBe(3500);
    expect(recovery.lastOutageMs).toBe(2500);
  });

  it('clamps a negative outage duration to zero', () => {
    const metrics = new BrokerMetricsService();
    metrics.recordRecovery(-500);
    const { recovery } = metrics.snapshot(FIXED_NOW);
    expect(recovery.totalOutageMs).toBe(0);
    expect(recovery.lastOutageMs).toBe(0);
  });

  it('takes the current outage duration from the injected health metrics', () => {
    const metrics = new BrokerMetricsService();
    expect(metrics.snapshot(FIXED_NOW).recovery.currentOutageMs).toBe(0);

    metrics.setBrokerHealth(
      healthMetrics({
        state: 'UNAVAILABLE',
        currentOutageMs: 90000,
        probesDuringOutage: 6,
      }),
    );
    const { recovery, broker } = metrics.snapshot(FIXED_NOW);
    expect(recovery.currentOutageMs).toBe(90000);
    expect(recovery.probesDuringCurrentOutage).toBe(6);
    expect(broker?.state).toBe('UNAVAILABLE');
  });

  it('replaces the injected health metrics instead of merging them', () => {
    const metrics = new BrokerMetricsService();
    metrics.setBrokerHealth(healthMetrics({ checksTotal: 1 }));
    metrics.setBrokerHealth(healthMetrics({ checksTotal: 9 }));
    expect(metrics.snapshot(FIXED_NOW).broker?.checksTotal).toBe(9);
  });
});

describe('BrokerMetricsService DLQ depth', () => {
  it('sums the queues that could be measured', () => {
    const metrics = new BrokerMetricsService();
    metrics.setDlqDepths([depth('a.dlq', 3), depth('b.dlq', 4)], FIXED_NOW);
    const { dlq } = metrics.snapshot(FIXED_NOW);
    expect(dlq.totalDepth).toBe(7);
    expect(dlq.queues.map((queue) => queue.queue)).toEqual(['a.dlq', 'b.dlq']);
    expect(dlq.measuredAt).toBe('2026-11-07T08:00:00.000Z');
  });

  it('ignores unmeasurable queues in the total but still lists them', () => {
    const metrics = new BrokerMetricsService();
    metrics.setDlqDepths([depth('a.dlq', 2), depth('missing.dlq', null)]);
    const { dlq } = metrics.snapshot(FIXED_NOW);
    expect(dlq.totalDepth).toBe(2);
    expect(dlq.queues).toHaveLength(2);
    expect(dlq.queues[1].exists).toBe(false);
  });

  it('reports a null total when nothing could be measured', () => {
    const metrics = new BrokerMetricsService();
    metrics.setDlqDepths([depth('a.dlq', null), depth('b.dlq', null)]);
    expect(metrics.snapshot(FIXED_NOW).dlq.totalDepth).toBeNull();

    metrics.setDlqDepths([]);
    expect(metrics.snapshot(FIXED_NOW).dlq.totalDepth).toBeNull();
  });

  it('reports zero depth as a real measurement, not as unknown', () => {
    const metrics = new BrokerMetricsService();
    metrics.setDlqDepths([depth('a.dlq', 0)]);
    expect(metrics.snapshot(FIXED_NOW).dlq.totalDepth).toBe(0);
  });

  it('copies the depths so a caller mutation cannot rewrite history', () => {
    const metrics = new BrokerMetricsService();
    const input = [depth('a.dlq', 1)];
    metrics.setDlqDepths(input);
    input.push(depth('b.dlq', 9));

    const snapshot = metrics.snapshot(FIXED_NOW);
    expect(snapshot.dlq.queues).toHaveLength(1);
    expect(snapshot.dlq.totalDepth).toBe(1);

    // Mutating a snapshot must not affect the next one either.
    (snapshot.dlq.queues as QueueDepth[]).push(depth('c.dlq', 5));
    expect(metrics.snapshot(FIXED_NOW).dlq.queues).toHaveLength(1);
  });
});
