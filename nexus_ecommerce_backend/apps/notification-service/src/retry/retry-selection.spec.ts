import { describe, expect, it } from 'vitest';
import { backoffDelayForAttempt, isRetryDue } from './retry-selection.js';

/** The schedule approved for NEB-77 (1m -> 5m -> 30m). */
const DELAYS: readonly number[] = [60000, 300000, 1800000];

const NOW = Date.parse('2026-11-07T08:00:00.000Z');

describe('backoffDelayForAttempt', () => {
  it('returns the delay at the attempt index, clamped to the schedule', () => {
    // Index is attemptCount - 1: a notification that was never dispatched and
    // one that failed its first attempt both wait the first step.
    expect(backoffDelayForAttempt(0, DELAYS)).toBe(60000);
    expect(backoffDelayForAttempt(1, DELAYS)).toBe(60000);
    expect(backoffDelayForAttempt(2, DELAYS)).toBe(300000);
  });

  it('reuses the last delay past the end of the schedule', () => {
    // The cap, not the schedule, ends the retries.
    expect(backoffDelayForAttempt(3, DELAYS)).toBe(1800000);
    expect(backoffDelayForAttempt(99, DELAYS)).toBe(1800000);
  });

  it('clamps a negative or fractional attempt count', () => {
    expect(backoffDelayForAttempt(-5, DELAYS)).toBe(60000);
    expect(backoffDelayForAttempt(1.7, DELAYS)).toBe(60000);
    expect(backoffDelayForAttempt(2.9, DELAYS)).toBe(300000);
  });

  it('treats an empty schedule as "retry on the next pass"', () => {
    expect(backoffDelayForAttempt(0, [])).toBe(0);
    expect(backoffDelayForAttempt(7, [])).toBe(0);
  });

  it('supports a single-step schedule', () => {
    expect(backoffDelayForAttempt(0, [5000])).toBe(5000);
    expect(backoffDelayForAttempt(4, [5000])).toBe(5000);
  });
});

describe('isRetryDue', () => {
  it('is due exactly at the boundary', () => {
    expect(
      isRetryDue({
        lastActivityAt: NOW - 60000,
        attemptCount: 1,
        delaysMs: DELAYS,
        now: NOW,
      }),
    ).toBe(true);
  });

  it('is not due one millisecond before the boundary', () => {
    expect(
      isRetryDue({
        lastActivityAt: NOW - 59999,
        attemptCount: 1,
        delaysMs: DELAYS,
        now: NOW,
      }),
    ).toBe(false);
  });

  it('is due after the boundary', () => {
    expect(
      isRetryDue({
        lastActivityAt: NOW - 60001,
        attemptCount: 1,
        delaysMs: DELAYS,
        now: NOW,
      }),
    ).toBe(true);
  });

  it('accepts Date and epoch-number inputs interchangeably', () => {
    const byNumber = isRetryDue({
      lastActivityAt: NOW - 60000,
      attemptCount: 0,
      delaysMs: DELAYS,
      now: NOW,
    });
    const byDate = isRetryDue({
      lastActivityAt: new Date(NOW - 60000),
      attemptCount: 0,
      delaysMs: DELAYS,
      now: new Date(NOW),
    });
    expect(byNumber).toBe(true);
    expect(byDate).toBe(byNumber);
  });

  it('defaults `now` to the current clock', () => {
    expect(
      isRetryDue({
        lastActivityAt: Date.now() - 3600000,
        attemptCount: 2,
        delaysMs: DELAYS,
      }),
    ).toBe(true);
    expect(
      isRetryDue({
        lastActivityAt: Date.now(),
        attemptCount: 2,
        delaysMs: DELAYS,
      }),
    ).toBe(false);
  });

  it('is always due with an empty schedule', () => {
    expect(
      isRetryDue({
        lastActivityAt: NOW,
        attemptCount: 0,
        delaysMs: [],
        now: NOW,
      }),
    ).toBe(true);
  });

  it('is not due when the last activity is in the future (clock skew)', () => {
    expect(
      isRetryDue({
        lastActivityAt: NOW + 5000,
        attemptCount: 0,
        delaysMs: DELAYS,
        now: NOW,
      }),
    ).toBe(false);
  });

  it('paces later attempts longer than earlier ones', () => {
    const elapsed = 120000; // 2 minutes since the last attempt
    expect(
      isRetryDue({
        lastActivityAt: NOW - elapsed,
        attemptCount: 0,
        delaysMs: DELAYS,
        now: NOW,
      }),
      'first retry after 1m is due at 2m',
    ).toBe(true);
    expect(
      isRetryDue({
        lastActivityAt: NOW - elapsed,
        attemptCount: 2,
        delaysMs: DELAYS,
        now: NOW,
      }),
      'third attempt needs 5m, so 2m is too early',
    ).toBe(false);
    expect(
      isRetryDue({
        lastActivityAt: NOW - elapsed,
        attemptCount: 1,
        delaysMs: DELAYS,
        now: NOW,
      }),
      'second attempt only needs 1m, so 2m is enough',
    ).toBe(true);
  });
});
