import { EventRegistryError } from './event-registry.error.js';

/**
 * Thrown when an incoming event has a version that is not supported by the consumer's Event Registry.
 * Consumers catching this error MUST route the message to the Dead Letter Queue (DLQ).
 */
export class UnsupportedEventVersionError extends EventRegistryError {
  public readonly errorCode = 'UNSUPPORTED_EVENT_VERSION';

  constructor(
    public readonly eventType: string,
    public readonly eventVersion: number,
    public readonly supportedVersions: readonly number[],
    public readonly eventId?: string,
  ) {
    super(
      `Unsupported version ${eventVersion} for event "${eventType}"${
        eventId ? ` (eventId: ${eventId})` : ''
      }. Supported versions are: [${supportedVersions.join(', ')}]. Routing to DLQ.`,
    );
  }
}
