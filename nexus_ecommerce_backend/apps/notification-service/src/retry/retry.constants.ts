import type { ConfigService } from '@nestjs/config';

/**
 * NEB-77 retry scheduler configuration.
 *
 * The SRS fixes the CAP (NOTIFICATION_RETRY_LIMIT, default 3 — enforced by
 * NotificationDispatchService since NEB-75) but not the pacing of the retries,
 * so the backoff below is the schedule approved for this ticket. It is
 * deliberately much slower than the broker retry profile (1s/5s/30s): these
 * retries hit a third-party provider (FCM, SendGrid) and are rate limited.
 */

export const DEFAULT_NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS = 60000;
export const DEFAULT_NOTIFICATION_RETRY_BACKOFF_MS: readonly number[] = [
  60000, 300000, 1800000,
];
export const DEFAULT_NOTIFICATION_DISPATCH_STALE_MS = 300000;
export const DEFAULT_NOTIFICATION_RETRY_BATCH_SIZE = 50;

/**
 * Marker written to delivery_attempts.error_code when an attempt left PENDING by
 * a crash is reclaimed. The column is free-form varchar(100) with no CHECK, and
 * the code is deliberately NOT added to PERMANENT_DELIVERY_ERROR_CODES: a crash
 * mid-send is a transient condition, so the notification stays retryable.
 */
export const STALE_ATTEMPT_ERROR_CODE = 'STALE_ATTEMPT_RECLAIMED';

export function notificationRetrySchedulerIntervalMs(
  config: ConfigService,
): number {
  return positiveInt(
    config.get<string>('NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS'),
    DEFAULT_NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS,
  );
}

/** Per-attempt delay before the next try; parsed from a comma separated list. */
export function notificationRetryBackoffMs(
  config: ConfigService,
): readonly number[] {
  const raw = config.get<string>('NOTIFICATION_RETRY_BACKOFF_MS');
  if (!raw) return DEFAULT_NOTIFICATION_RETRY_BACKOFF_MS;
  const parsed = raw
    .split(',')
    .map((value) => Number.parseInt(value.trim(), 10))
    .filter((value) => Number.isInteger(value) && value >= 0);
  return parsed.length > 0 ? parsed : DEFAULT_NOTIFICATION_RETRY_BACKOFF_MS;
}

export function notificationDispatchStaleMs(config: ConfigService): number {
  return positiveInt(
    config.get<string>('NOTIFICATION_DISPATCH_STALE_MS'),
    DEFAULT_NOTIFICATION_DISPATCH_STALE_MS,
  );
}

export function notificationRetryBatchSize(config: ConfigService): number {
  return positiveInt(
    config.get<string>('NOTIFICATION_RETRY_BATCH_SIZE'),
    DEFAULT_NOTIFICATION_RETRY_BATCH_SIZE,
  );
}

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}
