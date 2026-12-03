import { EventRegistryError } from './event-registry.error.js';

/**
 * Thrown when an event payload contains forbidden sensitive fields (passwords, tokens, cards, etc.).
 * Protects message broker logs and consumers from sensitive data leakage.
 */
export class SensitiveDataDetectedError extends EventRegistryError {
  public readonly errorCode = 'SENSITIVE_DATA_DETECTED';

  constructor(
    public readonly sensitiveKeys: readonly string[],
    public readonly eventType?: string,
    public readonly eventId?: string,
  ) {
    super(
      `Forbidden sensitive fields detected in event payload${eventType ? ` for "${eventType}"` : ''}${
        eventId ? ` (eventId: ${eventId})` : ''
      }: [${sensitiveKeys.join(', ')}]. Remove these fields before publishing.`,
    );
  }
}
