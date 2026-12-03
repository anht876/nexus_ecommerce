import { randomUUID } from 'node:crypto';
import type {
  CreateEnvelopeParams,
  EventEnvelope,
} from '../interfaces/event-envelope.interface.js';
import { EventEnvelopeSchema } from '../schemas/envelope.schema.js';
import { EventEnvelopeValidationError } from '../errors/event-validation.error.js';

/**
 * Builds and validates a standard EventEnvelope object.
 * Automatically generates `eventId`, `timestamp`, and `traceId` if not explicitly provided.
 */
export function buildEventEnvelope<T>(
  params: CreateEnvelopeParams<T>,
): EventEnvelope<T> {
  const envelope: EventEnvelope<T> = {
    eventId: params.eventId || randomUUID(),
    eventType: params.eventType,
    eventVersion: params.eventVersion,
    producer: params.producer,
    timestamp: params.timestamp || new Date().toISOString(),
    traceId: params.traceId || randomUUID(),
    payload: params.payload,
  };

  const validation = EventEnvelopeSchema.safeParse(envelope);
  if (!validation.success) {
    throw new EventEnvelopeValidationError(validation.error.issues, envelope);
  }

  return envelope;
}
