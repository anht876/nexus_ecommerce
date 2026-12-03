import {
  computeBackoffDelay,
  systemBackoffTimer,
  DEFAULT_BACKOFF_BASE_MS,
  DEFAULT_BACKOFF_JITTER_RATIO,
  DEFAULT_BACKOFF_MAX_MS,
  type BackoffTimer,
  type TimerLike,
} from './backoff.js';

/**
 * Broker health monitoring (NEB-77), application-level part.
 *
 * The monitor is deliberately free of NestJS, of the database and of the event
 * bus: it only probes connectivity, applies the SRS confirmation thresholds and
 * reports transitions plus metrics. Persisting the outage and turning a
 * transition into a `MessageBrokerUnavailable` / `MessageBrokerRecovered` event
 * is the calling service's job (notification-service does it in
 * `broker-health.service.ts`).
 *
 * Cadence:
 * - while AVAILABLE: one probe every `checkIntervalMs` (SRS default 30s);
 * - after a failed probe: retry on an exponential backoff with jitter
 *   (1s -> 30s) so an outage is CONFIRMED after `failureThreshold` consecutive
 *   failures within a few seconds instead of a few minutes;
 * - while UNAVAILABLE: keep probing on the same backoff until
 *   `recoveryThreshold` consecutive successes confirm the recovery.
 */

export type BrokerHealthState = 'AVAILABLE' | 'UNAVAILABLE';

/** Short UPPER_SNAKE_CASE codes; never a raw exception message. */
export const BROKER_FAILURE_REASON = {
  PROBE_FAILED: 'PROBE_FAILED',
  CHECK_TIMEOUT: 'CHECK_TIMEOUT',
  CONNECT_FAILED: 'CONNECT_FAILED',
  CONNECTION_CLOSED: 'CONNECTION_CLOSED',
  CHANNEL_CLOSED: 'CHANNEL_CLOSED',
} as const;

export type BrokerFailureReasonCode =
  (typeof BROKER_FAILURE_REASON)[keyof typeof BROKER_FAILURE_REASON];

/**
 * Reduces an unknown probe error to a short, safe reason code.
 *
 * Only `code` / `name` are read — both are short identifiers set by the driver
 * (e.g. `ECONNREFUSED`). `message` is never used: it can embed hostnames,
 * ports, vhosts or credentials, which the masking policy forbids in payloads.
 */
export function toBrokerFailureReason(
  error: unknown,
  fallback: string = BROKER_FAILURE_REASON.PROBE_FAILED,
): string {
  const candidate =
    typeof error === 'object' && error !== null
      ? ((error as { code?: unknown }).code ??
        (error as { name?: unknown }).name)
      : undefined;
  if (typeof candidate !== 'string') return fallback;
  // Reject anything that is not a short identifier (i.e. a human message).
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(candidate)) return fallback;
  if (candidate === 'Error') return fallback;
  return candidate.toUpperCase();
}

export interface BrokerHealthTransition {
  readonly from: BrokerHealthState;
  readonly to: BrokerHealthState;
  /** Short reason code of the last probe that triggered the transition. */
  readonly reason: string;
  /** Epoch ms of the transition. */
  readonly at: number;
  /** Epoch ms the confirmed outage started at (both directions). */
  readonly outageStartedAt: number;
  /** Length of the outage in ms (0 when transitioning to UNAVAILABLE). */
  readonly outageMs: number;
  readonly consecutiveFailures: number;
  readonly consecutiveSuccesses: number;
  /** Probe attempts made while the broker was considered unavailable. */
  readonly probesDuringOutage: number;
}

export interface BrokerProbeResult {
  readonly ok: boolean;
  /** Short reason code; null when the probe succeeded. */
  readonly reason: string | null;
  readonly at: number;
  readonly state: BrokerHealthState;
  readonly consecutiveFailures: number;
  readonly consecutiveSuccesses: number;
}

export interface BrokerHealthMetrics {
  readonly state: BrokerHealthState;
  readonly consecutiveFailures: number;
  readonly consecutiveSuccesses: number;
  readonly checksTotal: number;
  readonly checksFailed: number;
  readonly outageCount: number;
  /** Ongoing outage length in ms; 0 while AVAILABLE. */
  readonly currentOutageMs: number;
  readonly lastOutageMs: number | null;
  readonly probesDuringOutage: number;
  readonly lastReason: string | null;
  readonly lastCheckAt: number | null;
  readonly stateChangedAt: number | null;
  readonly nextCheckDelayMs: number | null;
  readonly startedAt: number | null;
}

export interface BrokerHealthMonitorOptions {
  /** One connectivity probe; must reject when the broker is unreachable. */
  readonly probe: () => Promise<void>;
  readonly checkIntervalMs?: number;
  readonly failureThreshold?: number;
  readonly recoveryThreshold?: number;
  readonly probeTimeoutMs?: number;
  readonly backoffBaseDelayMs?: number;
  readonly backoffMaxDelayMs?: number;
  readonly jitterRatio?: number;
  readonly timer?: BackoffTimer;
  readonly now?: () => number;
  readonly random?: () => number;
}

export const DEFAULT_BROKER_HEALTH_OPTIONS = {
  checkIntervalMs: 30000,
  failureThreshold: 3,
  recoveryThreshold: 2,
  probeTimeoutMs: 5000,
  backoffBaseDelayMs: DEFAULT_BACKOFF_BASE_MS,
  backoffMaxDelayMs: DEFAULT_BACKOFF_MAX_MS,
  jitterRatio: DEFAULT_BACKOFF_JITTER_RATIO,
} as const;

export class BrokerHealthMonitor {
  private readonly checkIntervalMs: number;
  private readonly failureThreshold: number;
  private readonly recoveryThreshold: number;
  private readonly probeTimeoutMs: number;
  private readonly backoffBaseDelayMs: number;
  private readonly backoffMaxDelayMs: number;
  private readonly jitterRatio: number;
  private readonly timer: BackoffTimer;
  private readonly now: () => number;
  private readonly random: () => number;

  private readonly listeners = new Set<(t: BrokerHealthTransition) => void>();
  private readonly probeListeners = new Set<(r: BrokerProbeResult) => void>();
  private state: BrokerHealthState = 'AVAILABLE';
  private consecutiveFailures = 0;
  private consecutiveSuccesses = 0;
  private checksTotal = 0;
  private checksFailed = 0;
  private outageCount = 0;
  private outageStartedAt: number | null = null;
  private lastOutageMs: number | null = null;
  private probesDuringOutage = 0;
  private lastReason: string | null = null;
  private lastCheckAt: number | null = null;
  private stateChangedAt: number | null = null;
  private nextCheckDelayMs: number | null = null;
  private startedAt: number | null = null;
  private timerHandle?: TimerLike;
  private stopped = true;
  private probing = false;
  private backoffAttempt = 0;

  constructor(private readonly options: BrokerHealthMonitorOptions) {
    this.checkIntervalMs =
      options.checkIntervalMs ?? DEFAULT_BROKER_HEALTH_OPTIONS.checkIntervalMs;
    this.failureThreshold = Math.max(
      1,
      options.failureThreshold ??
        DEFAULT_BROKER_HEALTH_OPTIONS.failureThreshold,
    );
    this.recoveryThreshold = Math.max(
      1,
      options.recoveryThreshold ??
        DEFAULT_BROKER_HEALTH_OPTIONS.recoveryThreshold,
    );
    this.probeTimeoutMs =
      options.probeTimeoutMs ?? DEFAULT_BROKER_HEALTH_OPTIONS.probeTimeoutMs;
    this.backoffBaseDelayMs =
      options.backoffBaseDelayMs ??
      DEFAULT_BROKER_HEALTH_OPTIONS.backoffBaseDelayMs;
    this.backoffMaxDelayMs =
      options.backoffMaxDelayMs ??
      DEFAULT_BROKER_HEALTH_OPTIONS.backoffMaxDelayMs;
    this.jitterRatio =
      options.jitterRatio ?? DEFAULT_BROKER_HEALTH_OPTIONS.jitterRatio;
    this.timer = options.timer ?? systemBackoffTimer;
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? Math.random;
  }

  /**
   * Restores a state read from durable storage before `start()`.
   *
   * Required so a process restart during an outage does not look like a NEW
   * outage (the caller would emit a duplicate MessageBrokerUnavailable) and so
   * the recovery is still detected: seeded UNAVAILABLE + a healthy broker ->
   * `recoveryThreshold` good probes -> transition to AVAILABLE with the outage
   * length measured from the persisted `outageStartedAt`.
   */
  seedState(state: BrokerHealthState, outageStartedAt?: number | null): void {
    this.state = state;
    this.outageStartedAt =
      state === 'UNAVAILABLE' ? (outageStartedAt ?? this.now()) : null;
    this.consecutiveFailures =
      state === 'UNAVAILABLE' ? this.failureThreshold : 0;
    this.consecutiveSuccesses = 0;
  }

  getState(): BrokerHealthState {
    return this.state;
  }

  onTransition(
    listener: (transition: BrokerHealthTransition) => void,
  ): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Notified after EVERY probe, successful or not, so the caller can log the
   * whole health-check activity (SRS: all broker-health activity is logged).
   */
  onProbe(listener: (result: BrokerProbeResult) => void): () => void {
    this.probeListeners.add(listener);
    return () => this.probeListeners.delete(listener);
  }

  /** Starts the periodic loop with an immediate first probe. */
  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.startedAt = this.now();
    this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timerHandle) {
      this.timer.clearTimeout(this.timerHandle);
      this.timerHandle = undefined;
    }
    this.nextCheckDelayMs = null;
  }

  getMetrics(): BrokerHealthMetrics {
    const now = this.now();
    return {
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      consecutiveSuccesses: this.consecutiveSuccesses,
      checksTotal: this.checksTotal,
      checksFailed: this.checksFailed,
      outageCount: this.outageCount,
      currentOutageMs:
        this.state === 'UNAVAILABLE' && this.outageStartedAt !== null
          ? Math.max(0, now - this.outageStartedAt)
          : 0,
      lastOutageMs: this.lastOutageMs,
      probesDuringOutage: this.probesDuringOutage,
      lastReason: this.lastReason,
      lastCheckAt: this.lastCheckAt,
      stateChangedAt: this.stateChangedAt,
      nextCheckDelayMs: this.nextCheckDelayMs,
      startedAt: this.startedAt,
    };
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.nextCheckDelayMs = delayMs;
    this.timerHandle = this.timer.setTimeout(() => {
      this.timerHandle = undefined;
      void this.runCheck();
    }, delayMs);
    this.timerHandle.unref?.();
  }

  /**
   * Runs one probe immediately, whether or not the periodic loop is running
   * (an explicitly requested check must also work while the loop is stopped,
   * e.g. an admin-triggered check or a test). Reentrant-safe: overlapping calls
   * are collapsed.
   */
  async checkOnce(): Promise<BrokerHealthState> {
    await this.runCheck(true);
    return this.state;
  }

  private async runCheck(explicit = false): Promise<void> {
    if (this.probing) return;
    if (this.stopped && !explicit) return;
    this.probing = true;
    let reason: string | null = null;
    try {
      await this.runProbe();
    } catch (error) {
      reason =
        error === PROBE_TIMEOUT
          ? BROKER_FAILURE_REASON.CHECK_TIMEOUT
          : toBrokerFailureReason(error);
    } finally {
      this.probing = false;
    }
    this.applyResult(reason);
    if (!this.stopped) this.schedule(this.nextDelay());
  }

  private async runProbe(): Promise<void> {
    let timeoutHandle: TimerLike | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timeoutHandle = this.timer.setTimeout(() => {
        reject(PROBE_TIMEOUT);
      }, this.probeTimeoutMs);
      timeoutHandle.unref?.();
    });
    try {
      await Promise.race([this.options.probe(), timeout]);
    } finally {
      if (timeoutHandle) this.timer.clearTimeout(timeoutHandle);
    }
  }

  private applyResult(reason: string | null): void {
    const at = this.now();
    this.checksTotal += 1;
    this.lastCheckAt = at;

    if (reason === null) {
      this.consecutiveSuccesses += 1;
      this.consecutiveFailures = 0;
      this.backoffAttempt = 0;
      if (this.state === 'UNAVAILABLE') {
        this.probesDuringOutage += 1;
        if (this.consecutiveSuccesses >= this.recoveryThreshold) {
          this.transitionTo('AVAILABLE', RECOVERY_REASON, at);
        }
      } else {
        this.lastReason = null;
      }
      this.emitProbe(null, at);
      return;
    }

    this.checksFailed += 1;
    this.consecutiveFailures += 1;
    this.consecutiveSuccesses = 0;
    this.lastReason = reason;
    if (this.state === 'UNAVAILABLE') this.probesDuringOutage += 1;
    if (
      this.state === 'AVAILABLE' &&
      this.consecutiveFailures >= this.failureThreshold
    ) {
      this.transitionTo('UNAVAILABLE', reason, at);
    }
    this.emitProbe(reason, at);
  }

  private emitProbe(reason: string | null, at: number): void {
    if (this.probeListeners.size === 0) return;
    const result: BrokerProbeResult = {
      ok: reason === null,
      reason,
      at,
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      consecutiveSuccesses: this.consecutiveSuccesses,
    };
    for (const listener of this.probeListeners) {
      try {
        listener(result);
      } catch {
        // A failing listener must not stop health monitoring.
      }
    }
  }

  private transitionTo(
    to: BrokerHealthState,
    reason: string,
    at: number,
  ): void {
    const from = this.state;
    if (from === to) return;
    const outageStartedAt = this.outageStartedAt ?? at;
    const outageMs = to === 'AVAILABLE' ? Math.max(0, at - outageStartedAt) : 0;
    const probesDuringOutage = this.probesDuringOutage;

    this.state = to;
    this.stateChangedAt = at;
    if (to === 'UNAVAILABLE') {
      this.outageStartedAt = at;
      this.outageCount += 1;
      this.probesDuringOutage = 0;
      this.consecutiveSuccesses = 0;
    } else {
      this.lastOutageMs = outageMs;
      this.outageStartedAt = null;
      this.probesDuringOutage = 0;
      this.consecutiveFailures = 0;
      this.lastReason = null;
    }

    const transition: BrokerHealthTransition = {
      from,
      to,
      reason,
      at,
      outageStartedAt,
      outageMs,
      consecutiveFailures: this.consecutiveFailures,
      consecutiveSuccesses: this.consecutiveSuccesses,
      probesDuringOutage,
    };
    for (const listener of this.listeners) {
      try {
        listener(transition);
      } catch {
        // A failing listener (e.g. DB down) must not stop health monitoring;
        // the caller logs its own failures.
      }
    }
  }

  /** Delay until the next probe: fixed interval when healthy, backoff otherwise. */
  private nextDelay(): number {
    const healthy =
      this.state === 'AVAILABLE' && this.consecutiveFailures === 0;
    if (healthy) return this.checkIntervalMs;
    const delay = computeBackoffDelay(this.backoffAttempt, {
      baseMs: this.backoffBaseDelayMs,
      maxMs: this.backoffMaxDelayMs,
      jitterRatio: this.jitterRatio,
      random: this.random,
    });
    this.backoffAttempt += 1;
    return delay;
  }
}

/** Sentinel so a probe timeout is distinguishable from a driver error. */
const PROBE_TIMEOUT = Symbol('BROKER_PROBE_TIMEOUT');

/** Reason reported on a transition back to AVAILABLE. */
const RECOVERY_REASON = 'RECOVERED';
