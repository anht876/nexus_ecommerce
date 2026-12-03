/**
 * Pure pacing rules of the notification retry scheduler (NEB-77).
 *
 * Kept apart from the service so every branch is unit-testable without a
 * database, mirroring how dispatch-policy.ts isolates the NEB-76 rules.
 *
 * The CAP is not decided here: NotificationDispatchService already refuses any
 * attempt beyond NOTIFICATION_RETRY_LIMIT (NEB-75) and records
 * RETRY_LIMIT_EXCEEDED. This module only decides WHEN the next attempt is due.
 */

/**
 * Delay before the next attempt given how many attempts already exist.
 *
 * The index is `attemptCount - 1`, clamped into the schedule: a notification
 * that was never dispatched (attemptCount 0, e.g. its post-commit hook failed)
 * and one that failed its FIRST attempt both wait delays[0]; after the second
 * attempt they wait delays[1], and so on. Past the end of the schedule the last
 * value is reused — the cap (NOTIFICATION_RETRY_LIMIT), not the schedule, ends
 * the retries. An empty schedule means "retry as soon as the scheduler runs".
 *
 * With the default schedule (60s / 5m / 30m) and the SRS cap of 3 attempts only
 * the first two steps are reachable; the third exists so raising the cap does
 * not silently collapse the pacing.
 */
export function backoffDelayForAttempt(
  attemptCount: number,
  delaysMs: readonly number[],
): number {
  if (delaysMs.length === 0) return 0;
  const index = Math.min(
    Math.max(Math.trunc(attemptCount) - 1, 0),
    delaysMs.length - 1,
  );
  return delaysMs[index];
}

/**
 * Whether a notification is due for another attempt.
 * `lastActivityAt` is the newest delivery_attempts.created_at, or the
 * notification's created_at when it was never dispatched.
 */
export function isRetryDue(params: {
  lastActivityAt: Date | number;
  attemptCount: number;
  delaysMs: readonly number[];
  now?: Date | number;
}): boolean {
  const now = toEpochMs(params.now ?? Date.now());
  const last = toEpochMs(params.lastActivityAt);
  const delay = backoffDelayForAttempt(params.attemptCount, params.delaysMs);
  return now - last >= delay;
}

function toEpochMs(value: Date | number): number {
  return typeof value === 'number' ? value : value.getTime();
}
