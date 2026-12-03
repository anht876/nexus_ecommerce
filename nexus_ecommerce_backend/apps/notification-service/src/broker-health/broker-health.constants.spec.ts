import type { ConfigService } from '@nestjs/config';
import { BROKER_ID_RABBITMQ } from '@nexus/event-bus';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BROKER_HEALTH_CHECK_INTERVAL_MS,
  DEFAULT_BROKER_HEALTH_FAILURE_THRESHOLD,
  DEFAULT_BROKER_HEALTH_PROBE_TIMEOUT_MS,
  DEFAULT_BROKER_HEALTH_RECOVERY_THRESHOLD,
  DEFAULT_BROKER_RECONNECT_BASE_DELAY_MS,
  DEFAULT_BROKER_RECONNECT_MAX_DELAY_MS,
  NOTIFICATION_BROKER_ID,
  NOTIFICATION_SERVICE_ID,
  loadBrokerHealthConfig,
} from './broker-health.constants.js';

function configWith(
  env: Record<string, string | undefined> = {},
): ConfigService {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

describe('loadBrokerHealthConfig defaults (NEB-77 approved values)', () => {
  const config = loadBrokerHealthConfig(configWith());

  it('monitors by default', () => {
    expect(config.enabled).toBe(true);
  });

  it('identifies the broker and the emitting service', () => {
    expect(config.brokerId).toBe('rabbitmq');
    expect(config.brokerId).toBe(BROKER_ID_RABBITMQ);
    expect(config.brokerId).toBe(NOTIFICATION_BROKER_ID);
    expect(config.serviceId).toBe('notification-service');
    expect(config.serviceId).toBe(NOTIFICATION_SERVICE_ID);
  });

  it('uses the approved thresholds and cadence', () => {
    expect(config.checkIntervalMs).toBe(30000);
    expect(config.failureThreshold).toBe(3);
    expect(config.recoveryThreshold).toBe(2);
    expect(config.probeTimeoutMs).toBe(5000);
    expect(config.reconnectBaseDelayMs).toBe(1000);
    expect(config.reconnectMaxDelayMs).toBe(30000);
  });

  it('exports the same values as named constants', () => {
    expect(DEFAULT_BROKER_HEALTH_CHECK_INTERVAL_MS).toBe(
      config.checkIntervalMs,
    );
    expect(DEFAULT_BROKER_HEALTH_FAILURE_THRESHOLD).toBe(
      config.failureThreshold,
    );
    expect(DEFAULT_BROKER_HEALTH_RECOVERY_THRESHOLD).toBe(
      config.recoveryThreshold,
    );
    expect(DEFAULT_BROKER_HEALTH_PROBE_TIMEOUT_MS).toBe(config.probeTimeoutMs);
    expect(DEFAULT_BROKER_RECONNECT_BASE_DELAY_MS).toBe(
      config.reconnectBaseDelayMs,
    );
    expect(DEFAULT_BROKER_RECONNECT_MAX_DELAY_MS).toBe(
      config.reconnectMaxDelayMs,
    );
  });
});

describe('loadBrokerHealthConfig overrides', () => {
  it('is disabled only by the exact string "false"', () => {
    expect(
      loadBrokerHealthConfig(configWith({ BROKER_HEALTH_ENABLED: 'false' }))
        .enabled,
    ).toBe(false);
    expect(
      loadBrokerHealthConfig(configWith({ BROKER_HEALTH_ENABLED: 'true' }))
        .enabled,
    ).toBe(true);
    // Documented behaviour: the switch is a strict !== 'false' test, so any
    // other spelling (including a typo) leaves monitoring ON, which is the
    // safe direction for an operational watchdog.
    expect(
      loadBrokerHealthConfig(configWith({ BROKER_HEALTH_ENABLED: 'FALSE' }))
        .enabled,
    ).toBe(true);
    expect(
      loadBrokerHealthConfig(configWith({ BROKER_HEALTH_ENABLED: '0' }))
        .enabled,
    ).toBe(true);
  });

  it('reads every numeric override', () => {
    const config = loadBrokerHealthConfig(
      configWith({
        BROKER_HEALTH_CHECK_INTERVAL_MS: '10000',
        BROKER_HEALTH_FAILURE_THRESHOLD: '5',
        BROKER_HEALTH_RECOVERY_THRESHOLD: '1',
        BROKER_HEALTH_PROBE_TIMEOUT_MS: '2500',
        BROKER_RECONNECT_BASE_DELAY_MS: '250',
        BROKER_RECONNECT_MAX_DELAY_MS: '4000',
      }),
    );
    expect(config.checkIntervalMs).toBe(10000);
    expect(config.failureThreshold).toBe(5);
    expect(config.recoveryThreshold).toBe(1);
    expect(config.probeTimeoutMs).toBe(2500);
    expect(config.reconnectBaseDelayMs).toBe(250);
    expect(config.reconnectMaxDelayMs).toBe(4000);
  });

  it('falls back on garbage, zero and negative numbers', () => {
    for (const bad of ['abc', '0', '-1', '', '  ']) {
      const config = loadBrokerHealthConfig(
        configWith({
          BROKER_HEALTH_CHECK_INTERVAL_MS: bad,
          BROKER_HEALTH_FAILURE_THRESHOLD: bad,
          BROKER_HEALTH_RECOVERY_THRESHOLD: bad,
          BROKER_HEALTH_PROBE_TIMEOUT_MS: bad,
          BROKER_RECONNECT_BASE_DELAY_MS: bad,
          BROKER_RECONNECT_MAX_DELAY_MS: bad,
        }),
      );
      expect(config.checkIntervalMs, `interval with "${bad}"`).toBe(30000);
      expect(config.failureThreshold, `failures with "${bad}"`).toBe(3);
      expect(config.recoveryThreshold, `recovery with "${bad}"`).toBe(2);
      expect(config.probeTimeoutMs, `timeout with "${bad}"`).toBe(5000);
      expect(config.reconnectBaseDelayMs, `base with "${bad}"`).toBe(1000);
      expect(config.reconnectMaxDelayMs, `max with "${bad}"`).toBe(30000);
    }
  });

  it('overrides the broker and service ids and ignores blank values', () => {
    const custom = loadBrokerHealthConfig(
      configWith({
        BROKER_ID: 'rabbitmq-cluster-a',
        NOTIFICATION_SERVICE_ID: 'notification-service',
      }),
    );
    expect(custom.brokerId).toBe('rabbitmq-cluster-a');
    expect(custom.serviceId).toBe('notification-service');

    const blank = loadBrokerHealthConfig(
      configWith({ BROKER_ID: '   ', NOTIFICATION_SERVICE_ID: '' }),
    );
    expect(blank.brokerId).toBe(NOTIFICATION_BROKER_ID);
    expect(blank.serviceId).toBe(NOTIFICATION_SERVICE_ID);
  });
});
