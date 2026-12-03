import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationDispatchService } from '../channels/dispatch.service.js';
import { BrokerMetricsService } from '../broker-health/broker-metrics.service.js';
import { NotificationRetryService } from './notification-retry.service.js';
import { isRetryDue } from './retry-selection.js';
import {
  notificationDispatchStaleMs,
  notificationRetryBackoffMs,
  notificationRetryBatchSize,
  notificationRetrySchedulerIntervalMs,
} from './retry.constants.js';

export interface RetryRunResult {
  readonly trigger: string;
  readonly reclaimedStaleAttempts: number;
  readonly candidates: number;
  readonly due: number;
  readonly outcomes: Readonly<Record<string, number>>;
  readonly errors: number;
}

/**
 * Notification retry scheduler (NEB-77).
 *
 * What it adds on top of NEB-75/NEB-76 — and nothing more:
 * - a periodic pass that calls `NotificationDispatchService.dispatch()` again for
 *   notifications left PENDING by a transient failure, paced by an exponential
 *   backoff (default 1m -> 5m -> 30m);
 * - reclaiming attempts stuck in PENDING after a crash, which otherwise block
 *   every later attempt.
 *
 * What it deliberately does NOT change: the retry cap (NOTIFICATION_RETRY_LIMIT,
 * enforced inside dispatch), the two-phase claim, the per-device retry
 * deduplication and the SENT/PENDING/FAILED semantics all stay exactly as NEB-76
 * defined them. The scheduler only decides WHEN to call dispatch again; dispatch
 * still decides whether a send may happen at all.
 *
 * NOT broker-gated on purpose: sending email/push goes to FCM and SendGrid over
 * HTTP and does not need RabbitMQ, so retries keep running while the broker is
 * down (SRS: operations depending on the broker pause, the rest keep running).
 * Only the outbox relay and the consumers consult the availability gate.
 */
@Injectable()
export class NotificationRetryScheduler
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationRetryScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly retries: NotificationRetryService,
    private readonly dispatch: NotificationDispatchService,
    private readonly metrics: BrokerMetricsService,
  ) {}

  onApplicationBootstrap(): void {
    this.start();
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  start(): void {
    if (this.timer) return;
    const intervalMs = notificationRetrySchedulerIntervalMs(this.config);
    this.timer = setInterval(() => {
      void this.runOnce('interval');
    }, intervalMs);
    // Never keep the process alive just for the scheduler tick.
    this.timer.unref?.();
    this.logger.log(
      `Notification retry scheduler started (interval ${intervalMs} ms, backoff ${notificationRetryBackoffMs(this.config).join('/')} ms, stale attempt threshold ${notificationDispatchStaleMs(this.config)} ms).`,
    );
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /** One scheduler pass; safe to call concurrently (overlapping passes skip). */
  async runOnce(trigger: string): Promise<RetryRunResult> {
    if (this.running) {
      return {
        trigger,
        reclaimedStaleAttempts: 0,
        candidates: 0,
        due: 0,
        outcomes: {},
        errors: 0,
      };
    }
    this.running = true;
    this.metrics.recordSchedulerRun();
    const delaysMs = notificationRetryBackoffMs(this.config);
    const outcomes: Record<string, number> = {};
    let reclaimed = 0;
    let candidates: Awaited<
      ReturnType<NotificationRetryService['selectCandidates']>
    > = [];
    let due = 0;
    let errors = 0;

    try {
      // 1. Un-block notifications whose attempt was interrupted by a crash.
      reclaimed = await this.retries.reclaimStaleAttempts(
        notificationDispatchStaleMs(this.config),
      );
      this.metrics.recordStaleAttemptsReclaimed(reclaimed);

      // 2. Collect the ones whose backoff has elapsed. The query pre-filters with
      //    the shortest delay; the authoritative per-attempt rule is isRetryDue.
      const minIdleMs = delaysMs.length > 0 ? Math.min(...delaysMs) : 0;
      candidates = await this.retries.selectCandidates({
        minIdleMs,
        limit: notificationRetryBatchSize(this.config),
      });
      const dueCandidates = candidates.filter((candidate) =>
        isRetryDue({
          lastActivityAt: candidate.lastActivityAt,
          attemptCount: candidate.attemptCount,
          delaysMs,
        }),
      );
      due = dueCandidates.length;

      // 3. Re-dispatch sequentially: dispatch performs provider HTTP calls and
      //    already serializes concurrent callers on the notification row.
      for (const candidate of dueCandidates) {
        try {
          const outcome = await this.dispatch.dispatch(candidate.id);
          outcomes[outcome.status] = (outcomes[outcome.status] ?? 0) + 1;
          this.metrics.recordDispatchRetry(outcome.status);
          this.logger.log(
            `Retry dispatch notificationId=${candidate.id} channel=${candidate.channel} attemptNo=${outcome.attemptNo ?? 'n/a'} status=${outcome.status}`,
          );
        } catch (error) {
          errors += 1;
          this.metrics.recordDispatchRetry('ERROR');
          // Masked: a raw error can carry a recipient address or a token.
          this.logger.error(
            `Retry dispatch failed notificationId=${candidate.id} reason=${error instanceof Error ? error.name : 'ERROR'}`,
          );
        }
      }

      if (due > 0 || reclaimed > 0) {
        this.logger.log(
          `Retry pass done trigger=${trigger} candidates=${candidates.length} due=${due} reclaimed=${reclaimed} errors=${errors}`,
        );
      }
      return {
        trigger,
        reclaimedStaleAttempts: reclaimed,
        candidates: candidates.length,
        due,
        outcomes,
        errors,
      };
    } catch (error) {
      // Database unavailable: nothing was sent, the next pass retries. No
      // notification is lost — PENDING rows stay PENDING.
      this.logger.error(
        `Retry pass failed trigger=${trigger} reason=${error instanceof Error ? error.name : 'ERROR'}`,
      );
      return {
        trigger,
        reclaimedStaleAttempts: reclaimed,
        candidates: candidates.length,
        due,
        outcomes,
        errors: errors + 1,
      };
    } finally {
      this.running = false;
    }
  }
}
