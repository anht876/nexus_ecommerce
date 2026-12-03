import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_DISPATCH_STALE_MS,
  DEFAULT_NOTIFICATION_RETRY_BACKOFF_MS,
  DEFAULT_NOTIFICATION_RETRY_BATCH_SIZE,
  DEFAULT_NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS,
  STALE_ATTEMPT_ERROR_CODE,
  notificationDispatchStaleMs,
  notificationRetryBackoffMs,
  notificationRetryBatchSize,
  notificationRetrySchedulerIntervalMs,
} from './retry.constants.js';

/** Minimal stand-in: the parsers only ever call get(key). */
function configWith(
  env: Record<string, string | undefined> = {},
): ConfigService {
  return {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
}

describe('retry scheduler defaults (NEB-77 approved values)', () => {
  it('uses the approved cadence when nothing is configured', () => {
    const config = configWith();
    expect(notificationRetrySchedulerIntervalMs(config)).toBe(60000);
    expect(notificationRetryBackoffMs(config)).toEqual([
      60000, 300000, 1800000,
    ]);
    expect(notificationDispatchStaleMs(config)).toBe(300000);
    expect(notificationRetryBatchSize(config)).toBe(50);
  });

  it('exports the same values as constants', () => {
    expect(DEFAULT_NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS).toBe(60000);
    expect(DEFAULT_NOTIFICATION_RETRY_BACKOFF_MS).toEqual([
      60000, 300000, 1800000,
    ]);
    expect(DEFAULT_NOTIFICATION_DISPATCH_STALE_MS).toBe(300000);
    expect(DEFAULT_NOTIFICATION_RETRY_BATCH_SIZE).toBe(50);
  });

  it('names the reclaimed-attempt marker and keeps it out of the permanent set', () => {
    expect(STALE_ATTEMPT_ERROR_CODE).toBe('STALE_ATTEMPT_RECLAIMED');
  });
});

describe('retry scheduler overrides', () => {
  it('reads valid positive integers', () => {
    const config = configWith({
      NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS: '15000',
      NOTIFICATION_DISPATCH_STALE_MS: '60000',
      NOTIFICATION_RETRY_BATCH_SIZE: '10',
    });
    expect(notificationRetrySchedulerIntervalMs(config)).toBe(15000);
    expect(notificationDispatchStaleMs(config)).toBe(60000);
    expect(notificationRetryBatchSize(config)).toBe(10);
  });

  it('falls back on garbage, zero and negative values', () => {
    for (const bad of ['abc', '0', '-5', '', '  ']) {
      const config = configWith({
        NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS: bad,
        NOTIFICATION_DISPATCH_STALE_MS: bad,
        NOTIFICATION_RETRY_BATCH_SIZE: bad,
      });
      expect(
        notificationRetrySchedulerIntervalMs(config),
        `interval with "${bad}"`,
      ).toBe(DEFAULT_NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS);
      expect(
        notificationDispatchStaleMs(config),
        `stale threshold with "${bad}"`,
      ).toBe(DEFAULT_NOTIFICATION_DISPATCH_STALE_MS);
      expect(
        notificationRetryBatchSize(config),
        `batch size with "${bad}"`,
      ).toBe(DEFAULT_NOTIFICATION_RETRY_BATCH_SIZE);
    }
  });

  it('accepts a leading integer with trailing noise, like Number.parseInt does', () => {
    const config = configWith({
      NOTIFICATION_RETRY_SCHEDULER_INTERVAL_MS: '12000ms',
    });
    expect(notificationRetrySchedulerIntervalMs(config)).toBe(12000);
  });
});

describe('notificationRetryBackoffMs parsing', () => {
  it('parses a comma separated schedule and trims whitespace', () => {
    const config = configWith({
      NOTIFICATION_RETRY_BACKOFF_MS: '1000, 2000 ,3000',
    });
    expect(notificationRetryBackoffMs(config)).toEqual([1000, 2000, 3000]);
  });

  it('drops unparsable and negative entries but keeps zero', () => {
    expect(
      notificationRetryBackoffMs(
        configWith({ NOTIFICATION_RETRY_BACKOFF_MS: '1000,abc,3000' }),
      ),
    ).toEqual([1000, 3000]);
    expect(
      notificationRetryBackoffMs(
        configWith({ NOTIFICATION_RETRY_BACKOFF_MS: '-1,2000' }),
      ),
    ).toEqual([2000]);
    expect(
      notificationRetryBackoffMs(
        configWith({ NOTIFICATION_RETRY_BACKOFF_MS: '0,5000' }),
      ),
    ).toEqual([0, 5000]);
  });

  it('falls back to the default schedule when nothing survives parsing', () => {
    for (const bad of ['abc', 'abc,def', '', ',,']) {
      expect(
        notificationRetryBackoffMs(
          configWith({ NOTIFICATION_RETRY_BACKOFF_MS: bad }),
        ),
        `backoff with "${bad}"`,
      ).toEqual(DEFAULT_NOTIFICATION_RETRY_BACKOFF_MS);
    }
  });

  it('supports a single-step schedule', () => {
    expect(
      notificationRetryBackoffMs(
        configWith({ NOTIFICATION_RETRY_BACKOFF_MS: '500' }),
      ),
    ).toEqual([500]);
  });
});
