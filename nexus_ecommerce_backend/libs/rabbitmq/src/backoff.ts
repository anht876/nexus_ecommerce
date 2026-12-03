/**
 * Exponential backoff with jitter, shared by the connection auto-reconnect loop
 * and the broker health monitor (NEB-77).
 *
 * `attemptIndex` is 0-based: 0 -> baseMs, 1 -> 2x, 2 -> 4x ... capped at maxMs.
 * Jitter is symmetric around the computed delay (`+/- jitterRatio * delay`) so
 * several services reconnecting after the same outage do not hammer the broker
 * in lockstep.
 */
export interface BackoffOptions {
  readonly baseMs: number;
  readonly maxMs: number;
  /** Fraction of the delay used as symmetric jitter, e.g. 0.2 -> +/-20%. */
  readonly jitterRatio: number;
  /** Injectable RNG for deterministic tests; defaults to Math.random. */
  readonly random?: () => number;
}

export const DEFAULT_BACKOFF_BASE_MS = 1000;
export const DEFAULT_BACKOFF_MAX_MS = 30000;
export const DEFAULT_BACKOFF_JITTER_RATIO = 0.2;

export function computeBackoffDelay(
  attemptIndex: number,
  options: BackoffOptions,
): number {
  const { baseMs, maxMs, jitterRatio } = options;
  const random = options.random ?? Math.random;
  const safeIndex = Math.max(0, Math.floor(attemptIndex));
  const capped = Math.min(maxMs, baseMs * 2 ** Math.min(safeIndex, 20));
  const jitterSpan = capped * jitterRatio;
  // random() in [0,1) -> offset in [-jitterSpan, +jitterSpan)
  const jittered = capped + (random() * 2 - 1) * jitterSpan;
  return Math.max(0, Math.round(jittered));
}

export interface TimerLike {
  unref?: () => void;
}

/** Minimal timer surface so tests can inject fake timers. */
export interface BackoffTimer {
  setTimeout(callback: () => void, ms: number): TimerLike;
  clearTimeout(handle: TimerLike): void;
}

export const systemBackoffTimer: BackoffTimer = {
  setTimeout: (callback, ms) =>
    setTimeout(callback, ms) as unknown as TimerLike,
  clearTimeout: (handle) => clearTimeout(handle as unknown as NodeJS.Timeout),
};
