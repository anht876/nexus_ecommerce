/**
 * Transient/permanent classification of normalized delivery error codes
 * (NEB-76, consumed by NEB-77).
 *
 * The vocabulary is channel-agnostic: adapters normalize provider-specific
 * errors (e.g. FCM `messaging/unavailable`) to these codes before anything
 * is persisted, so classification works from the stored
 * delivery_attempts.error_code / delivery_attempt_devices.error_code alone.
 *
 * Policy mirrors the consumer-side classifier (NEB-14): unknown codes are
 * assumed TRANSIENT (retryable) — retry is bounded by NOTIFICATION_RETRY_LIMIT
 * anyway, and treating unknown failures as permanent could silently drop
 * deliverable notifications.
 */

export type DeliveryErrorClassification = 'transient' | 'permanent';

/** Failures a retry can never fix (dead tokens, configuration, bad payload). */
export const PERMANENT_DELIVERY_ERROR_CODES: ReadonlySet<string> = new Set([
  // Token confirmed dead by the provider (auto-removed from device_tokens).
  'UNREGISTERED',
  'INVALID_REGISTRATION_TOKEN',
  // Permanent but NOT token-specific: generic bad argument (our payload may
  // be at fault), sender/project or credential mismatch — tokens are kept.
  'INVALID_ARGUMENT',
  'SENDER_ID_MISMATCH',
  'THIRD_PARTY_AUTH_ERROR',
  // Operational configuration problems.
  'PUSH_NO_DEVICES',
  'PUSH_NOT_CONFIGURED',
  'CHANNEL_ADAPTER_NOT_REGISTERED',
  'TOKEN_DECRYPTION_NOT_CONFIGURED',
  'TOKEN_DECRYPTION_FAILED',
  // Email channel (NEB-75): provider credentials, unknown/invalid recipient,
  // rejected payload, template problems and the dispatch retry cap.
  'EMAIL_NOT_CONFIGURED',
  'EMAIL_NO_RECIPIENT',
  'EMAIL_INVALID_RECIPIENT',
  'EMAIL_PROVIDER_AUTH',
  'EMAIL_BAD_REQUEST',
  'TEMPLATE_NOT_FOUND',
  'TEMPLATE_RENDER_FAILED',
  'TEMPLATE_VARS_MISSING',
  'RETRY_LIMIT_EXCEEDED',
]);

/** Known retryable failures (listed explicitly for documentation). */
export const TRANSIENT_DELIVERY_ERROR_CODES: ReadonlySet<string> = new Set([
  'UNAVAILABLE',
  'INTERNAL',
  'QUOTA_EXCEEDED',
  'FCM_ERROR',
  // Email channel (NEB-75): transport errors, throttling, provider 5xx.
  'EMAIL_PROVIDER_UNAVAILABLE',
  'EMAIL_RATE_LIMITED',
  'EMAIL_PROVIDER_ERROR',
]);

/**
 * Classifies a stored error code. Only meaningful for FAILED outcomes;
 * null/undefined/unknown codes classify as transient (see policy above).
 */
export function classifyDeliveryErrorCode(
  errorCode: string | null | undefined,
): DeliveryErrorClassification {
  if (errorCode && PERMANENT_DELIVERY_ERROR_CODES.has(errorCode)) {
    return 'permanent';
  }
  return 'transient';
}
