/**
 * Broker-wide topology constants for Project Nexus.
 */
export const EXCHANGE_EVENTS = 'nexus.events';
export const EXCHANGE_ALTERNATE = 'nexus.events.ae';
export const QUEUE_UNROUTED = 'system.unrouted';
export const DLQ_ROUTING_KEY = 'dead';
export const RETRY_COUNT_HEADER = 'x-retry-count';

export interface RetryProfile {
  readonly name: 'default' | 'critical';
  readonly delaysMs: readonly number[];
}

/** Default retry: 1s -> 5s -> 30s, then DLQ (max 3 retries). */
export const DEFAULT_RETRY_PROFILE: RetryProfile = {
  name: 'default',
  delaysMs: [1000, 5000, 30000],
};

/** Critical retry: 1s -> 5s -> 30s -> 2m -> 10m, then DLQ (max 5 retries). */
export const CRITICAL_RETRY_PROFILE: RetryProfile = {
  name: 'critical',
  delaysMs: [1000, 5000, 30000, 120000, 600000],
};

export const RETRY_PROFILES: Readonly<
  Record<'default' | 'critical', RetryProfile>
> = {
  default: DEFAULT_RETRY_PROFILE,
  critical: CRITICAL_RETRY_PROFILE,
};

/** Human-readable delay label used in retry queue names and routing keys. */
export function delayLabel(ms: number): string {
  if (ms % 60000 === 0) return `${ms / 60000}m`;
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${ms}ms`;
}
