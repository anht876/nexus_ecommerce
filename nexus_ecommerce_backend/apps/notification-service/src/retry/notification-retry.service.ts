import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { STALE_ATTEMPT_ERROR_CODE } from './retry.constants.js';

export interface RetryCandidate {
  id: string;
  /** Number of delivery_attempts rows that already exist for it. */
  attemptCount: number;
  /** Newest attempt time, or the notification's creation time when never sent. */
  lastActivityAt: Date;
  channel: string;
  type: string;
}

interface CandidateRow {
  id: string;
  attempt_count: number;
  last_activity_at: Date;
  channel: string;
  type: string;
}

/**
 * Database side of the notification retry scheduler (NEB-77).
 *
 * Two responsibilities, both read/write on tables this service owns:
 * 1. `selectCandidates` — notifications whose status is still PENDING (which,
 *    per the NEB-76 dispatch policy, means transient failures remain) with no
 *    attempt currently in flight.
 * 2. `reclaimStaleAttempts` — attempts left PENDING by a crash between the claim
 *    and the finalize phase of dispatch. Without this reclaim such a
 *    notification could never be retried: dispatch skips while an attempt is
 *    PENDING.
 *
 * No row is locked here on purpose. `NotificationDispatchService.dispatch()`
 * already claims the notification `FOR UPDATE` and returns SKIPPED_IN_FLIGHT for
 * a concurrent caller, so two schedulers (or a scheduler and a post-commit hook)
 * can never double-send. Holding a lock across the provider HTTP call would be
 * worse than relying on that existing serialization.
 *
 * The exact backoff rule lives in `retry-selection.ts`; the query below only
 * pre-filters with the SHORTER delay of the schedule so the pure rule stays the
 * single source of truth.
 */
@Injectable()
export class NotificationRetryService {
  private readonly logger = new Logger(NotificationRetryService.name);

  // DataSource must be a value import: emitDecoratorMetadata needs the runtime
  // class for NestJS constructor injection.
  constructor(private readonly db: DataSource) {}

  async selectCandidates(params: {
    /** Rows whose last activity is at least this many ms old are returned. */
    minIdleMs: number;
    limit: number;
  }): Promise<RetryCandidate[]> {
    const rows = (await this.db.query(
      `WITH agg AS (
         SELECT notification_id,
                COUNT(*)::int AS attempt_count,
                MAX(created_at) AS last_attempt_at,
                BOOL_OR(status = 'PENDING') AS in_flight
           FROM delivery_attempts
          GROUP BY notification_id
       )
       SELECT n.id,
              COALESCE(a.attempt_count, 0)::int AS attempt_count,
              COALESCE(a.last_attempt_at, n.created_at) AS last_activity_at,
              n.channel,
              n.type
         FROM notifications n
         LEFT JOIN agg a ON a.notification_id = n.id
        WHERE n.status = 'PENDING'
          AND COALESCE(a.in_flight, false) = false
          AND COALESCE(a.last_attempt_at, n.created_at)
                <= now() - make_interval(secs => $1 / 1000.0)
        ORDER BY COALESCE(a.last_attempt_at, n.created_at) ASC, n.id ASC
        LIMIT $2`,
      [Math.max(0, params.minIdleMs), params.limit],
    )) as CandidateRow[];
    return rows.map((row) => ({
      id: row.id,
      attemptCount: row.attempt_count,
      lastActivityAt: row.last_activity_at,
      channel: row.channel,
      type: row.type,
    }));
  }

  /**
   * Finalizes attempts stuck in PENDING for longer than `staleMs`.
   *
   * The reclaimed attempt keeps its attempt_no, so it still counts towards
   * NOTIFICATION_RETRY_LIMIT: reclaiming never grants an extra send. The
   * notification itself is left PENDING, which makes it eligible for the next
   * scheduled attempt.
   *
   * error_detail is a fixed, masked summary — never a provider message, never a
   * device token.
   */
  async reclaimStaleAttempts(staleMs: number): Promise<number> {
    const detail = JSON.stringify({
      reason: STALE_ATTEMPT_ERROR_CODE,
      reclaimedAt: new Date().toISOString(),
    });
    // This TypeORM version returns `[rows, rowCount]` for `UPDATE ...
    // RETURNING` (see device-tokens.service.ts / notification-history.service.ts
    // for the same convention), so the reclaimed rows are counted from RETURNING
    // rather than guessed from the driver result shape.
    const [rows] = (await this.db.query(
      `UPDATE delivery_attempts
          SET status = 'FAILED', error_code = $2, error_detail = $3
        WHERE status = 'PENDING'
          AND created_at < now() - make_interval(secs => $1 / 1000.0)
        RETURNING id`,
      [Math.max(0, staleMs), STALE_ATTEMPT_ERROR_CODE, detail],
    )) as [Array<{ id: string }>, number];
    const affected = rows.length;
    if (affected > 0) {
      this.logger.warn(
        `Reclaimed ${affected} stale in-flight delivery attempt(s) older than ${staleMs} ms as ${STALE_ATTEMPT_ERROR_CODE}.`,
      );
    }
    return affected;
  }
}
