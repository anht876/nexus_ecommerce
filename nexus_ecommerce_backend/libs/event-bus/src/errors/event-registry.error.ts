/**
 * Base abstract error for all Event Bus and Event Registry errors.
 * Facilitates Dead Letter Queue (DLQ) routing and error monitoring.
 */
export abstract class EventRegistryError extends Error {
  public abstract readonly errorCode: string;
  public readonly isDlqEligible: boolean = true;

  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
    // Maintains proper stack trace in V8 engines
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}
