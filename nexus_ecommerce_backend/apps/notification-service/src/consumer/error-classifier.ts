import { EventRegistryError } from '@nexus/event-bus';
import type { MessageOutcome } from '@nexus/rabbitmq';

/**
 * Error classification for handler failures (NEB-71, coordinated with NEB-77).
 * Permanent errors go straight to the DLQ (no retry), everything else is
 * treated as transient and retried with backoff by the RabbitMQ consumer base.
 *
 * Classification uses the `isDlqEligible` contract exported by
 * @nexus/event-bus: every EventRegistryError subclass (UnknownEventError,
 * UnsupportedEventVersionError, EventEnvelopeValidationError,
 * EventPayloadValidationError, SensitiveDataDetectedError) carries it.
 */

/**
 * Application-level permanent failure. Handlers throw it when re-delivery can
 * never succeed (bad business data, unsupported state). Inherits
 * isDlqEligible = true from EventRegistryError.
 */
export class NotificationPermanentError extends EventRegistryError {
  public readonly errorCode = 'NOTIFICATION_PERMANENT_FAILURE';
}

interface DlqEligibleLike {
  readonly isDlqEligible?: unknown;
}

export function classifyHandlerError(error: unknown): MessageOutcome {
  if (error instanceof EventRegistryError) {
    return error.isDlqEligible ? 'deadletter' : 'retry';
  }
  if (typeof error === 'object' && error !== null) {
    const flag = (error as DlqEligibleLike).isDlqEligible;
    if (typeof flag === 'boolean') {
      return flag ? 'deadletter' : 'retry';
    }
  }
  // Unknown failures are assumed transient (DB outage, network, timeout).
  return 'retry';
}
