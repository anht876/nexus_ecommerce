import { describe, expect, it, vi } from 'vitest';
import {
  BROKER_FAILURE_REASON,
  BrokerHealthMonitor,
  DEFAULT_BROKER_HEALTH_OPTIONS,
  toBrokerFailureReason,
  type BackoffTimer,
  type BrokerHealthTransition,
  type BrokerProbeResult,
  type TimerLike,
} from '../src/index.js';

/** Deterministic clock: tests advance it explicitly. */
function fakeClock(start = 1_700_000_000_000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    value: () => current,
  };
}

interface FakeTimerEntry extends TimerLike {
  readonly id: number;
  readonly callback: () => void;
  readonly delayMs: number;
  cancelled: boolean;
  fired: boolean;
  unrefCalls: number;
}

type FakeTimer = ReturnType<typeof createFakeTimer>;

function createFakeTimer() {
  const entries: FakeTimerEntry[] = [];
  let nextId = 1;
  const timer: BackoffTimer = {
    setTimeout(callback: () => void, delayMs: number): TimerLike {
      const entry: FakeTimerEntry = {
        id: nextId++,
        callback,
        delayMs,
        cancelled: false,
        fired: false,
        unrefCalls: 0,
        unref: () => undefined,
      };
      entry.unref = () => {
        entry.unrefCalls += 1;
      };
      entries.push(entry);
      return entry;
    },
    clearTimeout(handle: TimerLike) {
      (handle as FakeTimerEntry).cancelled = true;
    },
  };

  const live = () =>
    entries.filter((entry) => !entry.cancelled && !entry.fired);
  const fire = (entry: FakeTimerEntry) => {
    entry.fired = true;
    entry.callback();
  };

  return {
    timer,
    entries,
    pending: live,
    delays: () => live().map((entry) => entry.delayMs),
    fire,
    fireWithDelay(delayMs: number) {
      const entry = live().find((candidate) => candidate.delayMs === delayMs);
      if (!entry) throw new Error(`no pending timer with delay ${delayMs}ms`);
      fire(entry);
    },
  };
}

/** Probe the test drives: resolve, reject, hang, or count calls. */
function probeControl() {
  let mode: 'ok' | 'fail' | 'hang' = 'ok';
  let failure: unknown = Object.assign(new Error('ignored message'), {
    code: 'ECONNREFUSED',
  });
  const calls: number[] = [];
  return {
    calls,
    setOk: () => {
      mode = 'ok';
    },
    setFail: (error?: unknown) => {
      mode = 'fail';
      if (error !== undefined) failure = error;
    },
    setHang: () => {
      mode = 'hang';
    },
    probe: async () => {
      calls.push(calls.length);
      if (mode === 'ok') return;
      if (mode === 'hang') return new Promise<void>(() => undefined);
      throw failure;
    },
  };
}

interface MonitorFixture {
  monitor: BrokerHealthMonitor;
  clock: ReturnType<typeof fakeClock>;
  timers: FakeTimer;
  control: ReturnType<typeof probeControl>;
  transitions: BrokerHealthTransition[];
  probes: BrokerProbeResult[];
}

/** random() = 0.5 makes the symmetric jitter exactly 0, so delays are exact. */
function buildMonitor(
  overrides: {
    failureThreshold?: number;
    recoveryThreshold?: number;
    checkIntervalMs?: number;
    probeTimeoutMs?: number;
    backoffBaseDelayMs?: number;
    backoffMaxDelayMs?: number;
  } = {},
): MonitorFixture {
  const clock = fakeClock();
  const timers = createFakeTimer();
  const control = probeControl();
  const monitor = new BrokerHealthMonitor({
    probe: control.probe,
    random: () => 0.5,
    now: clock.now,
    timer: timers.timer,
    checkIntervalMs: overrides.checkIntervalMs ?? 1000,
    failureThreshold: overrides.failureThreshold ?? 3,
    recoveryThreshold: overrides.recoveryThreshold ?? 2,
    probeTimeoutMs: overrides.probeTimeoutMs ?? 50,
    backoffBaseDelayMs: overrides.backoffBaseDelayMs ?? 10,
    backoffMaxDelayMs: overrides.backoffMaxDelayMs ?? 40,
  });
  const transitions: BrokerHealthTransition[] = [];
  const probes: BrokerProbeResult[] = [];
  monitor.onTransition((transition) => transitions.push(transition));
  monitor.onProbe((result) => probes.push(result));
  return { monitor, clock, timers, control, transitions, probes };
}

/** Runs one probe; `start()` is required because a stopped monitor ignores it. */
async function check(fixture: MonitorFixture, advanceMs = 0): Promise<void> {
  fixture.clock.advance(advanceMs);
  await fixture.monitor.checkOnce();
}

/** Lets the microtask queue drain so a fired timer's async work completes. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('toBrokerFailureReason (unit)', () => {
  it('uses the short driver code, uppercased', () => {
    const error = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
    });
    expect(toBrokerFailureReason(error)).toBe('ECONNREFUSED');
  });

  it('falls back to the error name when there is no code', () => {
    // amqplib sets `name` explicitly; a bare subclass would inherit 'Error'.
    class ChannelClosedError extends Error {
      constructor(message: string) {
        super(message);
        this.name = 'ChannelClosedError';
      }
    }
    expect(toBrokerFailureReason(new ChannelClosedError('x'))).toBe(
      'CHANNELCLOSEDERROR',
    );
    // An error whose only identity is the generic name carries no information.
    class Plain extends Error {}
    expect(toBrokerFailureReason(new Plain('x'))).toBe(
      BROKER_FAILURE_REASON.PROBE_FAILED,
    );
  });

  it('NEVER leaks the error message (host, vhost, credentials)', () => {
    const secret = 'amqp://nexus:s3cr3t-pa55@10.0.0.5:5672/private-vhost';
    const error = Object.assign(new Error(`connect ECONNREFUSED ${secret}`), {
      code: 'ECONNREFUSED',
    });
    const reason = toBrokerFailureReason(error);
    expect(reason).toBe('ECONNREFUSED');
    expect(reason).not.toContain('s3cr3t');
    expect(reason).not.toContain('10.0.0.5');
    expect(reason).not.toContain('private-vhost');

    // An error carrying ONLY a sensitive message yields the fallback code.
    const fallback = toBrokerFailureReason(new Error(secret));
    expect(fallback).toBe(BROKER_FAILURE_REASON.PROBE_FAILED);
    expect(fallback).not.toContain('s3cr3t');
    expect(fallback).not.toContain('10.0.0.5');
  });

  it('rejects a human sentence smuggled in as a code', () => {
    expect(
      toBrokerFailureReason({ code: 'connect ECONNREFUSED 10.0.0.5:5672' }),
    ).toBe(BROKER_FAILURE_REASON.PROBE_FAILED);
  });

  it('treats the generic Error name as no information at all', () => {
    expect(toBrokerFailureReason(new Error('boom'))).toBe(
      BROKER_FAILURE_REASON.PROBE_FAILED,
    );
  });

  it('uses the fallback for non-object errors and honours a custom fallback', () => {
    expect(toBrokerFailureReason('socket hang up')).toBe(
      BROKER_FAILURE_REASON.PROBE_FAILED,
    );
    expect(toBrokerFailureReason(null)).toBe(
      BROKER_FAILURE_REASON.PROBE_FAILED,
    );
    expect(toBrokerFailureReason(undefined)).toBe(
      BROKER_FAILURE_REASON.PROBE_FAILED,
    );
    expect(toBrokerFailureReason(42, 'PUBLISH_FAILED')).toBe('PUBLISH_FAILED');
    expect(toBrokerFailureReason(new Error('x'), 'RELAY_PASS_FAILED')).toBe(
      'RELAY_PASS_FAILED',
    );
  });

  it('caps the reason at 64 characters', () => {
    expect(toBrokerFailureReason({ code: `E${'X'.repeat(200)}` })).toBe(
      BROKER_FAILURE_REASON.PROBE_FAILED,
    );
    expect(toBrokerFailureReason({ code: 'A'.repeat(64) })).toBe(
      'A'.repeat(64),
    );
  });

  it('documents the reason codes and the SRS defaults', () => {
    expect(BROKER_FAILURE_REASON.CHECK_TIMEOUT).toBe('CHECK_TIMEOUT');
    expect(BROKER_FAILURE_REASON.CONNECT_FAILED).toBe('CONNECT_FAILED');
    expect(DEFAULT_BROKER_HEALTH_OPTIONS.failureThreshold).toBe(3);
    expect(DEFAULT_BROKER_HEALTH_OPTIONS.recoveryThreshold).toBe(2);
    expect(DEFAULT_BROKER_HEALTH_OPTIONS.checkIntervalMs).toBe(30000);
  });
});

describe('BrokerHealthMonitor outage confirmation (unit)', () => {
  it('stays AVAILABLE below the failure threshold', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();
    fixture.control.setFail();

    await check(fixture);
    await check(fixture);

    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.transitions).toHaveLength(0);
    expect(fixture.monitor.getMetrics().consecutiveFailures).toBe(2);
  });

  it('declares UNAVAILABLE only on the Nth consecutive failure', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();
    fixture.control.setFail();

    await check(fixture);
    await check(fixture);
    expect(fixture.transitions).toHaveLength(0);

    await check(fixture);

    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.transitions).toHaveLength(1);
    const transition = fixture.transitions[0];
    expect(transition.from).toBe('AVAILABLE');
    expect(transition.to).toBe('UNAVAILABLE');
    expect(transition.reason).toBe('ECONNREFUSED');
    expect(transition.consecutiveFailures).toBe(3);
    expect(transition.consecutiveSuccesses).toBe(0);
    // The outage starts when it is CONFIRMED, not on the first failed probe.
    expect(transition.outageStartedAt).toBe(transition.at);
    expect(transition.outageMs).toBe(0);
    expect(fixture.monitor.getMetrics().outageCount).toBe(1);
  });

  it('an interleaved success resets the failure streak', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();

    fixture.control.setFail();
    await check(fixture);
    await check(fixture);
    fixture.control.setOk();
    await check(fixture);
    expect(fixture.monitor.getMetrics().consecutiveFailures).toBe(0);
    expect(fixture.monitor.getMetrics().consecutiveSuccesses).toBe(1);

    fixture.control.setFail();
    await check(fixture);
    await check(fixture);

    // Two failures after the reset: still short of the threshold of 3.
    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.transitions).toHaveLength(0);

    await check(fixture);
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
  });

  it('respects a threshold of 1', async () => {
    const fixture = buildMonitor({ failureThreshold: 1 });
    fixture.monitor.start();
    fixture.control.setFail();

    await check(fixture);

    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.transitions[0].consecutiveFailures).toBe(1);
  });

  it('does not emit a second transition while the outage continues', async () => {
    const fixture = buildMonitor({ failureThreshold: 1 });
    fixture.monitor.start();
    fixture.control.setFail();
    await check(fixture);
    await check(fixture);
    await check(fixture);

    expect(fixture.transitions).toHaveLength(1);
    expect(fixture.monitor.getMetrics().outageCount).toBe(1);
    // Failures keep being counted during the outage.
    expect(fixture.monitor.getMetrics().consecutiveFailures).toBe(3);
    expect(fixture.monitor.getMetrics().probesDuringOutage).toBe(2);
  });
});

describe('BrokerHealthMonitor recovery (unit)', () => {
  async function driveToOutage(fixture: MonitorFixture): Promise<void> {
    fixture.monitor.start();
    fixture.control.setFail();
    await check(fixture);
    await check(fixture);
    await check(fixture);
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
  }

  it('recovers only after the recovery threshold of consecutive successes', async () => {
    const fixture = buildMonitor();
    await driveToOutage(fixture);
    fixture.transitions.length = 0;

    fixture.control.setOk();
    await check(fixture, 5000);
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.transitions).toHaveLength(0);

    await check(fixture, 5000);

    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.transitions).toHaveLength(1);
    const transition = fixture.transitions[0];
    expect(transition.from).toBe('UNAVAILABLE');
    expect(transition.to).toBe('AVAILABLE');
    expect(transition.reason).toBe('RECOVERED');
    expect(transition.consecutiveSuccesses).toBe(2);
    expect(transition.consecutiveFailures).toBe(0);
    // outageMs spans from the confirmation of the outage to the recovery.
    expect(transition.outageMs).toBe(10000);
    expect(transition.outageStartedAt).toBeLessThan(transition.at);
    expect(transition.probesDuringOutage).toBe(2);
  });

  it('an interleaved failure resets the success streak', async () => {
    const fixture = buildMonitor();
    await driveToOutage(fixture);
    fixture.transitions.length = 0;

    fixture.control.setOk();
    await check(fixture);
    fixture.control.setFail();
    await check(fixture);
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.transitions).toHaveLength(0);

    fixture.control.setOk();
    await check(fixture);
    // Only one consecutive success again: no recovery yet.
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');

    await check(fixture);
    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.transitions).toHaveLength(1);
  });

  it('measures currentOutageMs while down and lastOutageMs after recovery', async () => {
    const fixture = buildMonitor();
    await driveToOutage(fixture);
    fixture.clock.advance(7000);
    expect(fixture.monitor.getMetrics().currentOutageMs).toBe(7000);
    expect(fixture.monitor.getMetrics().lastOutageMs).toBeNull();

    fixture.control.setOk();
    await check(fixture, 1000);
    await check(fixture, 1000);

    const metrics = fixture.monitor.getMetrics();
    expect(metrics.currentOutageMs).toBe(0);
    expect(metrics.lastOutageMs).toBe(9000);
    expect(metrics.state).toBe('AVAILABLE');
  });

  it('seedState restores an outage across a restart without counting a new one', async () => {
    const fixture = buildMonitor();
    const detectedAt = fixture.clock.value() - 120_000;

    // A process that restarted mid-outage: the state comes from durable storage.
    fixture.monitor.seedState('UNAVAILABLE', detectedAt);
    fixture.monitor.start();

    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    // No transition for the restored outage: nothing may record a second
    // MessageBrokerUnavailable for it.
    expect(fixture.transitions).toHaveLength(0);
    expect(fixture.monitor.getMetrics().outageCount).toBe(0);
    expect(fixture.monitor.getMetrics().currentOutageMs).toBe(120_000);

    fixture.control.setOk();
    await check(fixture, 60_000);
    await check(fixture, 60_000);

    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.transitions).toHaveLength(1);
    // The outage length spans the restart: measured from the seeded detection.
    expect(fixture.transitions[0].outageMs).toBe(240_000);
    expect(fixture.transitions[0].outageStartedAt).toBe(detectedAt);
    expect(fixture.monitor.getMetrics().outageCount).toBe(0);
  });

  it('seedState without a timestamp falls back to the current time', () => {
    const fixture = buildMonitor();
    fixture.monitor.seedState('UNAVAILABLE');
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.monitor.getMetrics().currentOutageMs).toBe(0);
    // The failure streak starts at the threshold, so no new outage is declared.
    expect(fixture.monitor.getMetrics().consecutiveFailures).toBe(3);
  });

  it('seedState(AVAILABLE) clears any outage bookkeeping', () => {
    const fixture = buildMonitor();
    fixture.monitor.seedState('UNAVAILABLE', fixture.clock.value() - 1000);
    fixture.monitor.seedState('AVAILABLE');
    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.monitor.getMetrics().currentOutageMs).toBe(0);
    expect(fixture.monitor.getMetrics().consecutiveFailures).toBe(0);
  });
});

describe('BrokerHealthMonitor probe errors (unit)', () => {
  it('maps a hung probe to CHECK_TIMEOUT', async () => {
    const fixture = buildMonitor({ failureThreshold: 1, probeTimeoutMs: 50 });
    fixture.monitor.start();
    fixture.control.setHang();

    const pending = fixture.monitor.checkOnce();
    // The probe timeout is the only pending timer with that delay.
    fixture.timers.fireWithDelay(50);
    await pending;

    expect(fixture.monitor.getMetrics().lastReason).toBe(
      BROKER_FAILURE_REASON.CHECK_TIMEOUT,
    );
    expect(fixture.transitions[0].reason).toBe(
      BROKER_FAILURE_REASON.CHECK_TIMEOUT,
    );
  });

  it('maps a rejected probe to the driver code, not the message', async () => {
    const fixture = buildMonitor({ failureThreshold: 1 });
    fixture.monitor.start();
    fixture.control.setFail(
      Object.assign(new Error('handshake failed for user:pass@10.9.9.9'), {
        code: 'CONNECTION_FORCED',
      }),
    );

    await check(fixture);

    expect(fixture.transitions[0].reason).toBe('CONNECTION_FORCED');
    const serialized = JSON.stringify(fixture.transitions[0]);
    expect(serialized).not.toContain('10.9.9.9');
    expect(serialized).not.toContain('user:pass');
  });

  it('cancels the probe timeout when the probe settles first', async () => {
    const fixture = buildMonitor({ probeTimeoutMs: 50 });
    fixture.monitor.start();
    await check(fixture);

    const timeouts = fixture.timers.entries.filter(
      (entry) => entry.delayMs === 50,
    );
    expect(timeouts).toHaveLength(1);
    expect(timeouts[0].cancelled).toBe(true);
  });
});

describe('BrokerHealthMonitor scheduling (unit)', () => {
  it('uses the fixed interval while healthy and backoff once a probe fails', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();

    fixture.control.setOk();
    await check(fixture);
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBe(1000);

    fixture.control.setFail();
    await check(fixture);
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBe(10);
    await check(fixture);
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBe(20);
    // The third failure confirms the outage; backoff keeps growing, then caps.
    await check(fixture);
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBe(40);
    await check(fixture);
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBe(40);

    // Good probes reset the backoff and, once recovered, the fixed interval.
    fixture.control.setOk();
    await check(fixture);
    await check(fixture);
    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBe(1000);
  });

  it('start() schedules an immediate first check and unrefs every timer', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();

    expect(fixture.timers.delays()).toEqual([0]);
    expect(fixture.monitor.getMetrics().startedAt).toBe(fixture.clock.value());

    // start() is idempotent: no second loop.
    fixture.monitor.start();
    expect(fixture.timers.delays()).toEqual([0]);

    fixture.timers.fireWithDelay(0);
    await flush();
    expect(fixture.control.calls).toHaveLength(1);
    expect(fixture.timers.entries.every((entry) => entry.unrefCalls >= 1)).toBe(
      true,
    );
  });

  it('drives the loop from the timer, not only from checkOnce', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();
    fixture.control.setOk();

    fixture.timers.fireWithDelay(0);
    await flush();
    fixture.timers.fireWithDelay(1000);
    await flush();
    fixture.timers.fireWithDelay(1000);
    await flush();

    expect(fixture.control.calls).toHaveLength(3);
    expect(fixture.monitor.getMetrics().checksTotal).toBe(3);
    expect(fixture.monitor.getMetrics().checksFailed).toBe(0);
  });

  it('stop() halts the loop; an explicit check still works but reschedules nothing', async () => {
    const fixture = buildMonitor();
    fixture.monitor.start();
    fixture.control.setOk();
    await check(fixture);
    const callsAfterLoop = fixture.control.calls.length;
    const timersAfterLoop = fixture.timers.entries.length;

    fixture.monitor.stop();
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBeNull();

    // A timer that was pending before the stop runs nothing.
    for (const entry of fixture.timers.pending()) fixture.timers.fire(entry);
    await flush();
    expect(fixture.control.calls).toHaveLength(callsAfterLoop);

    // An explicitly requested check (admin trigger, test) is still honoured...
    await fixture.monitor.checkOnce();
    expect(fixture.control.calls).toHaveLength(callsAfterLoop + 1);
    expect(fixture.monitor.getMetrics().checksTotal).toBe(callsAfterLoop + 1);
    // ...but it must not restart the loop: no schedule timer is added, only the
    // probe timeout that runProbe creates and cancels again.
    expect(fixture.monitor.getMetrics().nextCheckDelayMs).toBeNull();
    expect(fixture.timers.entries).toHaveLength(timersAfterLoop + 1);
    expect(fixture.timers.pending()).toHaveLength(0);
  });

  it('collapses concurrent checks into a single probe', async () => {
    const clock = fakeClock();
    const timers = createFakeTimer();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const probe = vi.fn(async () => {
      await gate;
    });
    const monitor = new BrokerHealthMonitor({
      probe,
      timer: timers.timer,
      now: clock.now,
      random: () => 0.5,
      checkIntervalMs: 1000,
      probeTimeoutMs: 10_000,
    });
    monitor.start();

    const first = monitor.checkOnce();
    const second = monitor.checkOnce();
    expect(probe).toHaveBeenCalledTimes(1);

    release();
    await Promise.all([first, second]);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(monitor.getMetrics().checksTotal).toBe(1);
  });
});

describe('BrokerHealthMonitor listeners and metrics (unit)', () => {
  it('reports every probe, success and failure alike', async () => {
    const fixture = buildMonitor({ failureThreshold: 2 });
    fixture.monitor.start();

    fixture.control.setOk();
    await check(fixture);
    fixture.control.setFail();
    await check(fixture);
    await check(fixture);

    expect(fixture.probes).toHaveLength(3);
    expect(fixture.probes[0]).toMatchObject({
      ok: true,
      reason: null,
      state: 'AVAILABLE',
      consecutiveSuccesses: 1,
    });
    expect(fixture.probes[1]).toMatchObject({
      ok: false,
      reason: 'ECONNREFUSED',
      state: 'AVAILABLE',
      consecutiveFailures: 1,
    });
    // The probe that confirms the outage already reports the new state.
    expect(fixture.probes[2]).toMatchObject({
      ok: false,
      reason: 'ECONNREFUSED',
      state: 'UNAVAILABLE',
      consecutiveFailures: 2,
    });
    expect(fixture.probes[0].at).toBe(fixture.clock.value());
  });

  it('unsubscribes probe and transition listeners', async () => {
    const fixture = buildMonitor({ failureThreshold: 1 });
    const extraProbes: BrokerProbeResult[] = [];
    const extraTransitions: BrokerHealthTransition[] = [];
    const offProbe = fixture.monitor.onProbe((result) =>
      extraProbes.push(result),
    );
    const offTransition = fixture.monitor.onTransition((transition) =>
      extraTransitions.push(transition),
    );
    fixture.monitor.start();
    fixture.control.setFail();
    await check(fixture);
    expect(extraProbes).toHaveLength(1);
    expect(extraTransitions).toHaveLength(1);

    offProbe();
    offTransition();
    fixture.control.setOk();
    await check(fixture);
    await check(fixture);

    expect(extraProbes).toHaveLength(1);
    expect(extraTransitions).toHaveLength(1);
    // The fixture listeners still receive everything.
    expect(fixture.probes).toHaveLength(3);
    expect(fixture.transitions).toHaveLength(2);
  });

  it('keeps monitoring when a transition listener throws', async () => {
    const fixture = buildMonitor({
      failureThreshold: 1,
      recoveryThreshold: 1,
    });
    fixture.monitor.onTransition(() => {
      throw new Error('database is down');
    });
    fixture.monitor.start();

    fixture.control.setFail();
    await check(fixture);
    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');

    fixture.control.setOk();
    await check(fixture);
    expect(fixture.monitor.getState()).toBe('AVAILABLE');
    expect(fixture.monitor.getMetrics().outageCount).toBe(1);
    expect(fixture.monitor.getMetrics().lastOutageMs).toBe(0);
  });

  it('keeps monitoring when a probe listener throws', async () => {
    const fixture = buildMonitor({ failureThreshold: 1 });
    fixture.monitor.onProbe(() => {
      throw new Error('logger blew up');
    });
    fixture.monitor.start();
    fixture.control.setFail();

    await check(fixture);

    expect(fixture.monitor.getState()).toBe('UNAVAILABLE');
    expect(fixture.monitor.getMetrics().checksFailed).toBe(1);
  });

  it('accumulates the full metric set', async () => {
    const fixture = buildMonitor({
      failureThreshold: 1,
      recoveryThreshold: 1,
    });
    expect(fixture.monitor.getMetrics()).toMatchObject({
      state: 'AVAILABLE',
      checksTotal: 0,
      checksFailed: 0,
      outageCount: 0,
      currentOutageMs: 0,
      lastOutageMs: null,
      probesDuringOutage: 0,
      lastReason: null,
      lastCheckAt: null,
      stateChangedAt: null,
      nextCheckDelayMs: null,
      startedAt: null,
    });

    fixture.monitor.start();
    fixture.control.setFail();
    await check(fixture);
    fixture.control.setOk();
    await check(fixture, 4000);

    const metrics = fixture.monitor.getMetrics();
    expect(metrics.checksTotal).toBe(2);
    expect(metrics.checksFailed).toBe(1);
    expect(metrics.outageCount).toBe(1);
    expect(metrics.lastOutageMs).toBe(4000);
    expect(metrics.currentOutageMs).toBe(0);
    expect(metrics.lastReason).toBeNull();
    expect(metrics.stateChangedAt).not.toBeNull();
    expect(metrics.startedAt).not.toBeNull();
    expect(metrics.lastCheckAt).toBe(fixture.clock.value());
  });
});
