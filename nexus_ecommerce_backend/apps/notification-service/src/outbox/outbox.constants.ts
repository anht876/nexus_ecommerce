import type { ConfigService } from '@nestjs/config';

/**
 * NEB-77 outbox constants.
 */

export const OUTBOX_STATUS = {
  /** Not published yet; the relay keeps retrying it. */
  PENDING: 'PENDING',
  /** Published and confirmed by RabbitMQ. */
  PUBLISHED: 'PUBLISHED',
  /** Permanently unpublishable (contract error). Never retried. */
  FAILED: 'FAILED',
} as const;

export type OutboxStatus = (typeof OUTBOX_STATUS)[keyof typeof OUTBOX_STATUS];

/**
 * Publish errors a retry can never fix: they come from the event contract
 * itself, so the row is parked as FAILED for an operator instead of looping
 * forever. Every OTHER error (connection loss, channel closed, confirm
 * timeout, database hiccup) is transient: the row stays PENDING and is retried
 * on the next relay pass, with NO attempt cap — a long broker outage must not
 * cost an event.
 */
export const OUTBOX_PERMANENT_ERROR_CODES: ReadonlySet<string> = new Set([
  // @nexus/event-bus error codes
  'UNKNOWN_EVENT_TYPE',
  'UNSUPPORTED_EVENT_VERSION',
  'INVALID_EVENT_ENVELOPE',
  'INVALID_EVENT_PAYLOAD',
  'SENSITIVE_DATA_DETECTED',
  'MALFORMED_JSON',
  // Local: no routing-key domain could be resolved for the event definition.
  'EVENT_DOMAIN_UNRESOLVED',
]);

export function isPermanentOutboxError(code: string | null): boolean {
  return code !== null && OUTBOX_PERMANENT_ERROR_CODES.has(code);
}

/** Column width of notification_outbox.last_error. */
export const OUTBOX_LAST_ERROR_MAX_LENGTH = 64;

export const DEFAULT_OUTBOX_RELAY_INTERVAL_MS = 5000;
export const DEFAULT_OUTBOX_RELAY_BATCH_SIZE = 50;
export const DEFAULT_OUTBOX_MAX_DRAIN_PASSES = 20;

export function outboxRelayIntervalMs(config: ConfigService): number {
  return positiveInt(
    config.get<string>('OUTBOX_RELAY_INTERVAL_MS'),
    DEFAULT_OUTBOX_RELAY_INTERVAL_MS,
  );
}

export function outboxRelayBatchSize(config: ConfigService): number {
  return positiveInt(
    config.get<string>('OUTBOX_RELAY_BATCH_SIZE'),
    DEFAULT_OUTBOX_RELAY_BATCH_SIZE,
  );
}

/** Safety bound so one tick cannot drain an unbounded backlog forever. */
export function outboxMaxDrainPasses(config: ConfigService): number {
  return positiveInt(
    config.get<string>('OUTBOX_RELAY_MAX_DRAIN_PASSES'),
    DEFAULT_OUTBOX_MAX_DRAIN_PASSES,
  );
}

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}
