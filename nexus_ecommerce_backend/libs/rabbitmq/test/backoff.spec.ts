import { describe, expect, it, vi } from 'vitest';
import {
  computeBackoffDelay,
  DEFAULT_BACKOFF_BASE_MS,
  DEFAULT_BACKOFF_JITTER_RATIO,
  DEFAULT_BACKOFF_MAX_MS,
  systemBackoffTimer,
} from '../src/index.js';

/** No jitter: random() = 0.5 maps to an offset of exactly 0. */
const NO_JITTER = {
  jitterRatio: DEFAULT_BACKOFF_JITTER_RATIO,
  random: () => 0.5,
};

describe('computeBackoffDelay (unit)', () => {
  it('grows exponentially from baseMs with a 0-based attempt index', () => {
    const options = { baseMs: 10, maxMs: 100000, ...NO_JITTER };
    expect(computeBackoffDelay(0, options)).toBe(10);
    expect(computeBackoffDelay(1, options)).toBe(20);
    expect(computeBackoffDelay(2, options)).toBe(40);
    expect(computeBackoffDelay(3, options)).toBe(80);
  });

  it('caps the delay at maxMs', () => {
    const options = { baseMs: 1000, maxMs: 5000, ...NO_JITTER };
    expect(computeBackoffDelay(0, options)).toBe(1000);
    expect(computeBackoffDelay(3, options)).toBe(5000);
    expect(computeBackoffDelay(50, options)).toBe(5000);
  });

  it('never overflows on a huge attempt index', () => {
    const options = {
      baseMs: 1000,
      maxMs: DEFAULT_BACKOFF_MAX_MS,
      ...NO_JITTER,
    };
    // 2 ** 1000 would be Infinity; the index is clamped before the exponent.
    expect(computeBackoffDelay(1000, options)).toBe(DEFAULT_BACKOFF_MAX_MS);
    expect(Number.isFinite(computeBackoffDelay(1e9, options))).toBe(true);
  });

  it('clamps a negative or fractional attempt index to the first step', () => {
    const options = { baseMs: 10, maxMs: 1000, ...NO_JITTER };
    expect(computeBackoffDelay(-1, options)).toBe(10);
    expect(computeBackoffDelay(-100, options)).toBe(10);
    // Math.floor: 1.9 behaves like attempt 1.
    expect(computeBackoffDelay(1.9, options)).toBe(20);
  });

  it('keeps jitter inside +/- jitterRatio of the computed delay', () => {
    const base = { baseMs: 1000, maxMs: 30000, jitterRatio: 0.2 };
    // random() = 0 -> -1 * span -> lowest allowed value.
    expect(computeBackoffDelay(0, { ...base, random: () => 0 })).toBe(800);
    // random() -> 1 (exclusive) -> just under +1 * span.
    expect(computeBackoffDelay(0, { ...base, random: () => 0.999999 })).toBe(
      1200,
    );
    // No jitter at all when the ratio is 0.
    expect(
      computeBackoffDelay(2, {
        baseMs: 100,
        maxMs: 10000,
        jitterRatio: 0,
        random: () => 0,
      }),
    ).toBe(400);
  });

  it('spreads delays across RNG values so services do not reconnect in lockstep', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 25; i += 1) {
      seen.add(
        computeBackoffDelay(1, {
          baseMs: 1000,
          maxMs: 30000,
          jitterRatio: 0.2,
          random: Math.random,
        }),
      );
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('never returns a negative delay when jitter exceeds the delay', () => {
    expect(
      computeBackoffDelay(0, {
        baseMs: 1,
        maxMs: 10,
        jitterRatio: 5,
        random: () => 0,
      }),
    ).toBe(0);
  });

  it('applies jitter to the CAPPED value, so maxMs is never exceeded by ratio', () => {
    const delay = computeBackoffDelay(30, {
      baseMs: 1000,
      maxMs: 5000,
      jitterRatio: 0.2,
      random: () => 0.999999,
    });
    expect(delay).toBeLessThanOrEqual(6000);
    expect(delay).toBeGreaterThan(5000 - 1000);
  });

  it('systemBackoffTimer schedules and clears a real timer', async () => {
    vi.useFakeTimers();
    try {
      const callback = vi.fn();
      systemBackoffTimer.setTimeout(callback, 50);
      expect(callback).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);
      expect(callback).toHaveBeenCalledTimes(1);

      const second = systemBackoffTimer.setTimeout(callback, 50);
      systemBackoffTimer.clearTimeout(second);
      vi.advanceTimersByTime(100);
      expect(callback).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exposes the documented defaults', () => {
    expect(DEFAULT_BACKOFF_BASE_MS).toBe(1000);
    expect(DEFAULT_BACKOFF_MAX_MS).toBe(30000);
    expect(DEFAULT_BACKOFF_JITTER_RATIO).toBe(0.2);
  });
});
