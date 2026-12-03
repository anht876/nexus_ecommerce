import type { ConsumeMessage } from 'amqplib';
import type { EventEnvelope } from '@nexus/event-bus';

/** Outcome of handling a message, deciding how the consumer finalizes it. */
export type MessageOutcome = 'ack' | 'retry' | 'deadletter';

export type MessageHandler = (
  envelope: EventEnvelope,
  message: ConsumeMessage,
) => Promise<MessageOutcome> | MessageOutcome;

/**
 * Per-service idempotency hook. Consumers must be at-least-once safe, so each
 * service implements this using its own `processed_messages` table.
 */
export interface MessageIdempotency {
  isProcessed(eventId: string): Promise<boolean>;
  markProcessed(eventId: string): Promise<void>;
}
