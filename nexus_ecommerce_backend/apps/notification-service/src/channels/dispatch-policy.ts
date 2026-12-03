import type { DeviceDeliveryResult } from './channel-adapter.interface.js';
import { classifyDeliveryErrorCode } from './delivery-error-classifier.js';

/**
 * Pure status/aggregate policy for one dispatch attempt (NEB-76). Kept apart
 * from NotificationDispatchService so every branch is unit-testable without
 * a database.
 *
 * Vocabulary:
 * - delivery_attempts.status: PENDING (claimed, send in flight) -> SENT
 *   (every target accepted) | PARTIAL (some accepted, some failed) | FAILED
 *   (nothing accepted, or an aggregate failure before any per-target send).
 * - notifications.status: SENT means "the provider accepted the delivery"
 *   (for FCM: accepted for delivery; NOT a device-delivery confirmation —
 *   DELIVERED is reserved for provider webhooks/receipts, e.g. NEB-75 email).
 *   PENDING means "transient failures remain; NEB-77 may retry the failed
 *   devices up to NOTIFICATION_RETRY_LIMIT". FAILED is terminal-permanent.
 */

export type AttemptStatus = 'PENDING' | 'SENT' | 'PARTIAL' | 'FAILED';
export type NotificationStatusAfterAttempt = 'SENT' | 'PENDING' | 'FAILED';
export type AttemptClassification = 'transient' | 'permanent' | null;

export interface AttemptCounts {
  targetCount: number;
  sentCount: number;
  transientCount: number;
  permanentCount: number;
}

export function countDeviceResults(
  results: readonly DeviceDeliveryResult[],
): AttemptCounts {
  let sentCount = 0;
  let transientCount = 0;
  let permanentCount = 0;
  for (const result of results) {
    if (result.status === 'SENT') sentCount += 1;
    else if (classifyDeliveryErrorCode(result.errorCode) === 'permanent')
      permanentCount += 1;
    else transientCount += 1;
  }
  return {
    targetCount: results.length,
    sentCount,
    transientCount,
    permanentCount,
  };
}

export function attemptStatusFor(counts: AttemptCounts): AttemptStatus {
  if (counts.targetCount > 0 && counts.sentCount === counts.targetCount)
    return 'SENT';
  if (counts.sentCount > 0) return 'PARTIAL';
  return 'FAILED';
}

/**
 * Terminal decision for the notification after an attempt with per-target
 * results:
 * - any transient failure -> PENDING (NEB-77 retries ONLY the transiently
 *   failed devices; already-SENT devices are never re-sent to);
 * - else at least one SENT -> SENT (remaining failures are permanent: a
 *   retry cannot improve them);
 * - else -> FAILED.
 */
export function notificationStatusFor(
  counts: AttemptCounts,
): NotificationStatusAfterAttempt {
  if (counts.transientCount > 0) return 'PENDING';
  return counts.sentCount > 0 ? 'SENT' : 'FAILED';
}

/** Classification reported to the caller (NEB-77): transient wins. */
export function classificationFor(
  counts: AttemptCounts,
): AttemptClassification {
  if (counts.transientCount > 0) return 'transient';
  if (counts.sentCount === 0 && counts.targetCount > 0) return 'permanent';
  return null;
}

/**
 * Masked, token-free summary stored in delivery_attempts.error_detail:
 * counts plus the DISTINCT normalized error codes. Never raw provider
 * messages, never tokens, never per-device identifiers.
 */
export function attemptDetailSummary(
  counts: AttemptCounts,
  errorCodes: readonly (string | null)[],
): string {
  const distinct = [...new Set(errorCodes.filter(Boolean))] as string[];
  return JSON.stringify({
    targets: counts.targetCount,
    sent: counts.sentCount,
    failedTransient: counts.transientCount,
    failedPermanent: counts.permanentCount,
    errorCodes: distinct.sort(),
  });
}

/** First per-target error code, for delivery_attempts.error_code. */
export function firstErrorCode(
  results: readonly DeviceDeliveryResult[],
): string | null {
  for (const result of results) {
    if (result.status === 'FAILED' && result.errorCode) return result.errorCode;
  }
  return null;
}
