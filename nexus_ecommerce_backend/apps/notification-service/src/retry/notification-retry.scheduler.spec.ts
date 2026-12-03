import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { NotificationDispatchService } from '../channels/dispatch.service.js';
import { BrokerMetricsService } from '../broker-health/broker-metrics.service.js';
import { NotificationRetryScheduler } from './notification-retry.scheduler.js';
import type {
  NotificationRetryService,
  RetryCandidate,
} from './notification-retry.service.js';
import { STALE_ATTEMPT_ERROR_CODE } from './retry.constants.js';

function candidate(
  id: string,
  attemptCount: number,
  idleMinutes: number,
): RetryCandidate {
  return {
    id,
    attemptCount,
    lastActivityAt: new Date(Date.now() - idleMinutes * 60000),
    channel: 'PUSH',
    type: 'AUCTION',
  };
}

function build(
  options: {
    candidates?: RetryCandidate[];
    reclaim?: number;
    dispatchError?: Error | null;
    dispatchImpl?: ReturnType<typeof vi.fn>;
    env?: Record<string, string>;
  } = {},
) {
  const envMap: Record<string, string> = {
    NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS: '1000',
    NOTIFICATION_RETRY_BACKOFF_MS: '60000,300000,1800000',
    NOTIFICATION_DISPATCH_STALE_MS: '300000',
    NOTIFICATION_RETRY_BATCH_SIZE: '10',
    ...options.env,
  };
  const config = {
    get: (key: string) => envMap[key],
  } as unknown as ConfigService;

  const selectCandidates = vi.fn(async () => options.candidates ?? []);
  const reclaimStaleAttempts = vi.fn(async () => options.reclaim ?? 0);
  const retries = {
    selectCandidates,
    reclaimStaleAttempts,
  } as unknown as NotificationRetryService;

  const dispatch =
    options.dispatchImpl ??
    vi.fn(async () => {
      if (options.dispatchError) throw options.dispatchError;
      return {
        status: 'PENDING_RETRY' as const,
        attemptNo: 2,
        notificationStatus: 'PENDING' as const,
        classification: 'transient' as const,
        errorCode: null,
      };
    });
  const metrics = new BrokerMetricsService();
  const scheduler = new NotificationRetryScheduler(
    config,
    retries,
    { dispatch } as unknown as NotificationDispatchService,
    metrics,
  );
  return {
    scheduler,
    metrics,
    dispatch,
    selectCandidates,
    reclaimStaleAttempts,
  };
}

describe('NotificationRetryScheduler', () => {
  it('reclaims stale attempts before selecting candidates', async () => {
    const order: string[] = [];
    const harness = build({ reclaim: 2 });
    (
      harness.reclaimStaleAttempts as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(async () => {
      order.push('reclaim');
      return 2;
    });
    (
      harness.selectCandidates as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(async () => {
      order.push('select');
      return [];
    });

    const result = await harness.scheduler.runOnce('test');
    expect(order).toEqual(['reclaim', 'select']);
    expect(result.reclaimedStaleAttempts).toBe(2);
    expect(harness.metrics.snapshot().retries.staleAttemptsReclaimed).toBe(2);
  });

  it('pre-filters with the SHORTEST backoff so the pure rule stays authoritative', async () => {
    const harness = build();
    await harness.scheduler.runOnce('test');
    const [params] = (
      harness.selectCandidates as unknown as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [{ minIdleMs: number; limit: number }];
    expect(params.minIdleMs).toBe(60000);
    expect(params.limit).toBe(10);
  });

  it('dispatches only the notifications whose backoff has elapsed', async () => {
    const harness = build({
      candidates: [
        // 1 attempt, idle 10 minutes -> due (backoff 60s).
        candidate('due-1', 1, 10),
        // 1 attempt, idle 10 seconds -> not due yet.
        candidate('not-due', 1, 1 / 6),
        // 2 attempts, idle 10 minutes -> due (backoff 5m).
        candidate('due-2', 2, 10),
        // 2 attempts, idle 2 minutes -> not due yet (backoff 5m).
        candidate('not-due-2', 2, 2),
      ],
    });

    const result = await harness.scheduler.runOnce('test');
    expect(result.candidates).toBe(4);
    expect(result.due).toBe(2);
    const dispatched = (
      harness.dispatch as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.map((call) => call[0]);
    expect(dispatched).toEqual(['due-1', 'due-2']);
    expect(result.outcomes).toEqual({ PENDING_RETRY: 2 });
    expect(harness.metrics.snapshot().retries.dispatchRetries).toBe(2);
  });

  it('keeps the batch going when one dispatch fails', async () => {
    const dispatchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error('adapter exploded'))
      .mockResolvedValueOnce({
        status: 'SENT',
        attemptNo: 2,
        notificationStatus: 'SENT',
        classification: null,
        errorCode: null,
      });
    const harness = build({
      candidates: [candidate('a', 1, 10), candidate('b', 1, 10)],
      dispatchImpl,
    });

    const result = await harness.scheduler.runOnce('test');
    expect(result.errors).toBe(1);
    expect(result.outcomes).toEqual({ SENT: 1 });
    expect(dispatchImpl).toHaveBeenCalledTimes(2);
    expect(harness.metrics.snapshot().retries.dispatchRetries).toBe(2);
  });

  it('survives a database failure without throwing and without losing notifications', async () => {
    const harness = build();
    (
      harness.selectCandidates as unknown as ReturnType<typeof vi.fn>
    ).mockRejectedValue(new Error('db down'));

    const result = await harness.scheduler.runOnce('test');
    expect(result.errors).toBe(1);
    expect(harness.dispatch).not.toHaveBeenCalled();
  });

  it('collapses overlapping passes', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const harness = build();
    (
      harness.selectCandidates as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(async () => {
      await gate;
      return [];
    });

    const first = harness.scheduler.runOnce('first');
    const second = await harness.scheduler.runOnce('second');
    expect(second.candidates).toBe(0);
    expect(second.trigger).toBe('second');
    release?.();
    await first;
    expect(harness.selectCandidates).toHaveBeenCalledTimes(1);
  });

  it('runs on the interval and stops cleanly', async () => {
    vi.useFakeTimers();
    try {
      const harness = build({
        env: { NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS: '1000' },
      });
      harness.scheduler.start();
      await vi.advanceTimersByTimeAsync(3000);
      expect(
        (harness.reclaimStaleAttempts as unknown as ReturnType<typeof vi.fn>)
          .mock.calls.length,
      ).toBe(3);

      harness.scheduler.stop();
      await vi.advanceTimersByTimeAsync(3000);
      expect(
        (harness.reclaimStaleAttempts as unknown as ReturnType<typeof vi.fn>)
          .mock.calls.length,
      ).toBe(3);
      expect(harness.metrics.snapshot().retries.schedulerRuns).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes the stale threshold and reclaim marker to the database', async () => {
    const harness = build();
    await harness.scheduler.runOnce('test');
    expect(harness.reclaimStaleAttempts).toHaveBeenCalledWith(300000);
    expect(STALE_ATTEMPT_ERROR_CODE).toBe('STALE_ATTEMPT_RECLAIMED');
  });
});
