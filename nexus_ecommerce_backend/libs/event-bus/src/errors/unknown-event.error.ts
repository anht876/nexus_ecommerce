import { EventRegistryError } from './event-registry.error.js';

/**
 * Thrown when an incoming event has an eventType that is not registered in the Event Registry.
 * Consumers catching this error MUST route the message to the Dead Letter Queue (DLQ).
 */
export class UnknownEventError extends EventRegistryError {
  public readonly errorCode = 'UNKNOWN_EVENT_TYPE';

  constructor(
    public readonly eventType: string,
    public readonly eventId?: string,
    public readonly producer?: string,
  ) {
    super(
      `Unknown event type "${eventType}"${producer ? ` from producer "${producer}"` : ''}${
        eventId ? ` (eventId: ${eventId})` : ''
      }. The event is not registered in the Event Registry. Routing to DLQ.`,
    );
  }
}
