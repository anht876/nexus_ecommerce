import type { ConfigService } from '@nestjs/config';
import {
  EventEnvelopeValidationError,
  EventPayloadValidationError,
  SensitiveDataDetectedError,
  UnknownEventError,
  UnsupportedEventVersionError,
} from '@nexus/event-bus';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OUTBOX_MAX_DRAIN_PASSES,
  DEFAULT_OUTBOX_RELAY_BATCH_SIZE,
  DEFAULT_OUTBOX_RELAY_INTERVAL_MS,
  OUTBOX_LAST_ERROR_MAX_LENGTH,
  OUTBOX_PERMANENT_ERROR_CODES,
  OUTBOX_STATUS,
  isPermanentOutboxError,
  outboxMaxDrainPasses,
  outboxRelayBatchSize,
  outboxRelayIntervalMs,
} from './outbox.constants.js';

function configWith(
  env: Record<string, string | undefined> = {},
): ConfigService {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

/** Every permanent error the @nexus/event-bus registry can throw. */
function eventBusErrors(): Array<{ name: string; errorCode: string }> {
  return [
    new UnknownEventError('NotRegistered'),
    new UnsupportedEventVersionError('OrderPaid', 9, [1]),
    new EventEnvelopeValidationError([]),
    new EventPayloadValidationError('OrderPaid', 1, []),
    new SensitiveDataDetectedError(['password']),
  ].map((error) => ({
    name: error.constructor.name,
    errorCode: (error as { errorCode: string }).errorCode,
  }));
}

describe('OUTBOX_STATUS', () => {
  it('has exactly the three states the schema CHECK allows', () => {
    expect(OUTBOX_STATUS).toEqual({
      PENDING: 'PENDING',
      PUBLISHED: 'PUBLISHED',
      FAILED: 'FAILED',
    });
  });

  it('keeps last_error within the column width', () => {
    // notification_outbox.last_error is varchar(64).
    expect(OUTBOX_LAST_ERROR_MAX_LENGTH).toBe(64);
    for (const code of OUTBOX_PERMANENT_ERROR_CODES) {
      expect(code.length).toBeLessThanOrEqual(OUTBOX_LAST_ERROR_MAX_LENGTH);
    }
  });
});

describe('isPermanentOutboxError', () => {
  it('treats every listed contract error as permanent', () => {
    for (const code of OUTBOX_PERMANENT_ERROR_CODES) {
      expect(isPermanentOutboxError(code), `${code} must be permanent`).toBe(
        true,
      );
    }
  });

  it('covers every error the event bus can throw at publish time', () => {
    // Drift guard: if @nexus/event-bus renames an errorCode, the relay would
    // silently treat it as transient and retry a row that can never publish.
    for (const error of eventBusErrors()) {
      expect(
        OUTBOX_PERMANENT_ERROR_CODES.has(error.errorCode),
        `${error.name} (${error.errorCode}) must be listed as permanent`,
      ).toBe(true);
      expect(isPermanentOutboxError(error.errorCode)).toBe(true);
    }
  });

  it('includes the local unresolved-domain code', () => {
    expect(isPermanentOutboxError('EVENT_DOMAIN_UNRESOLVED')).toBe(true);
  });

  it('treats null, unknown and transport errors as transient', () => {
    expect(isPermanentOutboxError(null)).toBe(false);
    for (const code of [
      'ECONNREFUSED',
      'CONNECTION_CLOSED',
      'CHANNEL_CLOSED',
      'CHECK_TIMEOUT',
      'PUBLISH_FAILED',
      'DB_WRITE_FAILED',
      '',
      // Case sensitive on purpose: a lowercased code is not a known contract.
      'unknown_event_type',
    ]) {
      expect(isPermanentOutboxError(code), `${code} must stay retryable`).toBe(
        false,
      );
    }
  });
});

describe('outbox relay configuration', () => {
  it('uses the approved defaults', () => {
    const config = configWith();
    expect(outboxRelayIntervalMs(config)).toBe(5000);
    expect(outboxRelayBatchSize(config)).toBe(50);
    expect(outboxMaxDrainPasses(config)).toBe(20);
    expect(DEFAULT_OUTBOX_RELAY_INTERVAL_MS).toBe(5000);
    expect(DEFAULT_OUTBOX_RELAY_BATCH_SIZE).toBe(50);
    expect(DEFAULT_OUTBOX_MAX_DRAIN_PASSES).toBe(20);
  });

  it('reads valid overrides', () => {
    const config = configWith({
      OUTBOX_RELAY_INTERVAL_MS: '2500',
      OUTBOX_RELAY_BATCH_SIZE: '10',
      OUTBOX_RELAY_MAX_DRAIN_PASSES: '3',
    });
    expect(outboxRelayIntervalMs(config)).toBe(2500);
    expect(outboxRelayBatchSize(config)).toBe(10);
    expect(outboxMaxDrainPasses(config)).toBe(3);
  });

  it('falls back on garbage, zero and negative values', () => {
    for (const bad of ['abc', '0', '-10', '', '  ']) {
      const config = configWith({
        OUTBOX_RELAY_INTERVAL_MS: bad,
        OUTBOX_RELAY_BATCH_SIZE: bad,
        OUTBOX_RELAY_MAX_DRAIN_PASSES: bad,
      });
      expect(outboxRelayIntervalMs(config), `interval with "${bad}"`).toBe(
        DEFAULT_OUTBOX_RELAY_INTERVAL_MS,
      );
      expect(outboxRelayBatchSize(config), `batch with "${bad}"`).toBe(
        DEFAULT_OUTBOX_RELAY_BATCH_SIZE,
      );
      expect(outboxMaxDrainPasses(config), `passes with "${bad}"`).toBe(
        DEFAULT_OUTBOX_MAX_DRAIN_PASSES,
      );
    }
  });
});
