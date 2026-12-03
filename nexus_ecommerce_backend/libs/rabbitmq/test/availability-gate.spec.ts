import { describe, expect, it, vi } from 'vitest';
import {
  DefaultBrokerAvailabilityGate,
  type BrokerAvailabilityGate,
} from '../src/index.js';

describe('DefaultBrokerAvailabilityGate (unit)', () => {
  it('starts available by default and can start closed', () => {
    expect(new DefaultBrokerAvailabilityGate().isAvailable()).toBe(true);
    expect(new DefaultBrokerAvailabilityGate(true).isAvailable()).toBe(true);
    expect(new DefaultBrokerAvailabilityGate(false).isAvailable()).toBe(false);
  });

  it('setAvailable returns true only on an actual change', () => {
    const gate = new DefaultBrokerAvailabilityGate(true);
    expect(gate.setAvailable(true)).toBe(false);
    expect(gate.setAvailable(false)).toBe(true);
    expect(gate.setAvailable(false)).toBe(false);
    expect(gate.setAvailable(true)).toBe(true);
    expect(gate.isAvailable()).toBe(true);
  });

  it('notifies listeners only when the value changes', () => {
    const gate = new DefaultBrokerAvailabilityGate(true);
    const listener = vi.fn();
    gate.onChange(listener);

    gate.setAvailable(true);
    expect(listener).not.toHaveBeenCalled();

    gate.setAvailable(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(false);

    gate.setAvailable(false);
    expect(listener).toHaveBeenCalledTimes(1);

    gate.setAvailable(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(true);
  });

  it('notifies every listener, in subscription order', () => {
    const gate = new DefaultBrokerAvailabilityGate(true);
    const order: string[] = [];
    gate.onChange(() => order.push('first'));
    gate.onChange(() => order.push('second'));

    gate.setAvailable(false);

    expect(order).toEqual(['first', 'second']);
  });

  it('a throwing listener does not block the others nor the flag change', () => {
    const gate = new DefaultBrokerAvailabilityGate(true);
    const reached = vi.fn();
    gate.onChange(() => {
      throw new Error('subscriber blew up');
    });
    gate.onChange(reached);

    expect(() => gate.setAvailable(false)).not.toThrow();
    expect(reached).toHaveBeenCalledWith(false);
    expect(gate.isAvailable()).toBe(false);
  });

  it('unsubscribe stops notifications for that listener only', () => {
    const gate = new DefaultBrokerAvailabilityGate(true);
    const staying = vi.fn();
    const leaving = vi.fn();
    gate.onChange(staying);
    const off = gate.onChange(leaving);

    off();
    gate.setAvailable(false);

    expect(staying).toHaveBeenCalledTimes(1);
    expect(leaving).not.toHaveBeenCalled();
    // Unsubscribing twice is harmless.
    expect(off()).toBe(false);
  });

  it('satisfies the read-only gate contract used by relays', () => {
    const gate: BrokerAvailabilityGate = new DefaultBrokerAvailabilityGate();
    expect(gate.isAvailable()).toBe(true);
    const off = gate.onChange(() => undefined);
    expect(typeof off).toBe('function');
  });
});
