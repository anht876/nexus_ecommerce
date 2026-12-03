import type { ConfigService } from '@nestjs/config';
import { BROKER_ID_RABBITMQ } from '@nexus/event-bus';

/**
 * NEB-77 broker-health configuration.
 *
 * The SRS defines the behaviour ("periodic check; on failure retry, then record
 * an error event; on recovery record a restoration event; operations depending
 * on the broker pause while the rest keep running") but no numbers, so the
 * defaults below are the values approved for this ticket and every one of them
 * is overridable by environment variable.
 */

/** Service name used as `serviceId` in the broker-health event payloads. */
export const NOTIFICATION_SERVICE_ID = 'notification-service';

/** Only broker technology in the Nexus stack. */
export const NOTIFICATION_BROKER_ID = BROKER_ID_RABBITMQ;

export const DEFAULT_BROKER_HEALTH_CHECK_INTERVAL_MS = 30000;
export const DEFAULT_BROKER_HEALTH_FAILURE_THRESHOLD = 3;
export const DEFAULT_BROKER_HEALTH_RECOVERY_THRESHOLD = 2;
export const DEFAULT_BROKER_HEALTH_PROBE_TIMEOUT_MS = 5000;
export const DEFAULT_BROKER_RECONNECT_BASE_DELAY_MS = 1000;
export const DEFAULT_BROKER_RECONNECT_MAX_DELAY_MS = 30000;

export interface BrokerHealthConfig {
  readonly enabled: boolean;
  readonly brokerId: string;
  readonly serviceId: string;
  readonly checkIntervalMs: number;
  readonly failureThreshold: number;
  readonly recoveryThreshold: number;
  readonly probeTimeoutMs: number;
  readonly reconnectBaseDelayMs: number;
  readonly reconnectMaxDelayMs: number;
}

export function loadBrokerHealthConfig(
  config: ConfigService,
): BrokerHealthConfig {
  return {
    // Monitoring is on by default; tests that drive the monitor manually turn
    // the periodic loop off.
    enabled: config.get<string>('BROKER_HEALTH_ENABLED') !== 'false',
    brokerId: config.get<string>('BROKER_ID')?.trim() || NOTIFICATION_BROKER_ID,
    serviceId:
      config.get<string>('NOTIFICATION_SERVICE_ID')?.trim() ||
      NOTIFICATION_SERVICE_ID,
    checkIntervalMs: positiveInt(
      config.get<string>('BROKER_HEALTH_CHECK_INTERVAL_MS'),
      DEFAULT_BROKER_HEALTH_CHECK_INTERVAL_MS,
    ),
    failureThreshold: positiveInt(
      config.get<string>('BROKER_HEALTH_FAILURE_THRESHOLD'),
      DEFAULT_BROKER_HEALTH_FAILURE_THRESHOLD,
    ),
    recoveryThreshold: positiveInt(
      config.get<string>('BROKER_HEALTH_RECOVERY_THRESHOLD'),
      DEFAULT_BROKER_HEALTH_RECOVERY_THRESHOLD,
    ),
    probeTimeoutMs: positiveInt(
      config.get<string>('BROKER_HEALTH_PROBE_TIMEOUT_MS'),
      DEFAULT_BROKER_HEALTH_PROBE_TIMEOUT_MS,
    ),
    reconnectBaseDelayMs: positiveInt(
      config.get<string>('BROKER_RECONNECT_BASE_DELAY_MS'),
      DEFAULT_BROKER_RECONNECT_BASE_DELAY_MS,
    ),
    reconnectMaxDelayMs: positiveInt(
      config.get<string>('BROKER_RECONNECT_MAX_DELAY_MS'),
      DEFAULT_BROKER_RECONNECT_MAX_DELAY_MS,
    ),
  };
}

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}
