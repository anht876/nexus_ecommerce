/**
 * Standard Event Envelope for all Project Nexus asynchronous domain messages over RabbitMQ.
 */
export interface EventEnvelope<T = unknown> {
  /**
   * Unique UUID v4 identifying this specific event emission.
   * Consumers MUST use this value as an idempotency key to prevent duplicate processing.
   */
  readonly eventId: string;

  /**
   * Exact event name in PascalCase from the SRS Event Message Table (e.g., 'BidPlaced', 'OrderPaid').
   */
  readonly eventType: string;

  /**
   * Positive integer representing the contract schema version (1, 2, 3...).
   */
  readonly eventVersion: number;

  /**
   * Microservice identifier that produced and published this event (e.g., 'auction-service').
   */
  readonly producer: string;

  /**
   * Event occurrence timestamp formatted in ISO 8601 UTC (e.g., '2026-10-18T08:00:00.000Z').
   */
  readonly timestamp: string;

  /**
   * Distributed trace identifier (UUID v4 or W3C Trace Context) for cross-service observability.
   */
  readonly traceId: string;

  /**
   * Strongly-typed event business data conforming to its registered version schema.
   */
  readonly payload: T;
}

/**
 * Parameters required to build or publish an event envelope.
 */
export interface CreateEnvelopeParams<T> {
  readonly eventType: string;
  readonly eventVersion: number;
  readonly producer: string;
  readonly payload: T;
  readonly traceId?: string;
  readonly eventId?: string;
  readonly timestamp?: string;
}
