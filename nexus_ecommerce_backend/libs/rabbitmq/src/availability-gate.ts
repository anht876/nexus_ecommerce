/**
 * Broker availability gate (NEB-77).
 *
 * A single place that answers "may I touch RabbitMQ right now?" so every
 * broker-dependent component of a service (event consumer, outbox relay,
 * health-event publisher) pauses and resumes together, while work that does not
 * need the broker (HTTP API, email/push dispatch and its retry scheduler) keeps
 * running normally — SRS: broker-dependent operations pause, the rest keep
 * running.
 *
 * The gate is intentionally framework-free and exported from the shared library
 * so the future cross-service outbox relay (NEB-63) can integrate with the same
 * contract instead of inventing its own flag.
 */

export type AvailabilityListener = (available: boolean) => void;

export interface BrokerAvailabilityGate {
  /** True while the broker is confirmed reachable. */
  isAvailable(): boolean;
  /** Subscribes to availability changes; returns the unsubscribe function. */
  onChange(listener: AvailabilityListener): () => void;
}

export class DefaultBrokerAvailabilityGate implements BrokerAvailabilityGate {
  private readonly listeners = new Set<AvailabilityListener>();
  private available: boolean;

  constructor(initial = true) {
    this.available = initial;
  }

  isAvailable(): boolean {
    return this.available;
  }

  /**
   * Sets the flag and notifies listeners only on an actual change.
   * Returns true when the value changed. Listener errors are swallowed so one
   * broken subscriber cannot block the others (the caller logs them).
   */
  setAvailable(next: boolean): boolean {
    if (this.available === next) return false;
    this.available = next;
    for (const listener of this.listeners) {
      try {
        listener(next);
      } catch {
        // Ignored on purpose: see doc above.
      }
    }
    return true;
  }

  onChange(listener: AvailabilityListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
