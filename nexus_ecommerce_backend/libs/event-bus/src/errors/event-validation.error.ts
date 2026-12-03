import type { ZodIssue } from 'zod';
import { EventRegistryError } from './event-registry.error.js';

/**
 * Thrown when an event envelope fails base schema validation.
 */
export class EventEnvelopeValidationError extends EventRegistryError {
  public readonly errorCode = 'INVALID_EVENT_ENVELOPE';

  constructor(
    public readonly issues: readonly ZodIssue[],
    public readonly rawData?: unknown,
  ) {
    super(
      `Invalid event envelope structure: ${issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ')}`,
    );
  }
}

/**
 * Thrown when an event payload fails its registered Zod schema validation.
 * When encountered during consuming, this message is unprocessable and must be sent to DLQ.
 */
export class EventPayloadValidationError extends EventRegistryError {
  public readonly errorCode = 'INVALID_EVENT_PAYLOAD';

  constructor(
    public readonly eventType: string,
    public readonly eventVersion: number,
    public readonly issues: readonly ZodIssue[],
    public readonly eventId?: string,
  ) {
    super(
      `Payload validation failed for event "${eventType}" v${eventVersion}${
        eventId ? ` (eventId: ${eventId})` : ''
      }: ${issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join('; ')}`,
    );
  }
}
