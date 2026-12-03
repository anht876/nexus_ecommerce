import { z } from 'zod';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';
import { ANY_NEXUS_SERVICE_PRODUCER } from './stub-events.event.js';

/**
 * Finalized payload contracts of the two broker-health events (NEB-77).
 *
 * These were registry stubs until NEB-77 emitted them for the first time; the
 * real schemas below replace the stubs and clear `stub: true` (approved by the
 * user). Both are System-domain events: any of the 8 Nexus services detects and
 * reports its own broker outage, so the definition producer stays the
 * ANY_NEXUS_SERVICE_PRODUCER metadata marker while the envelope carries the
 * real service name.
 *
 * Data-minimisation rules (CLAUDE.md masking policy):
 * - `reason` is a SHORT stable code, never a raw exception message: provider or
 *   driver error text can embed hostnames, credentials or connection strings.
 * - No `lastError` field on purpose.
 * - Timestamps are ISO 8601 UTC (`Z` only), matching the envelope contract.
 */

/** Only broker technology in the Nexus stack. */
export const BROKER_ID_RABBITMQ = 'rabbitmq';

/**
 * Known short reason codes for `MessageBrokerUnavailable.reason`. The schema
 * accepts any short uppercase code so a service may add its own without a
 * contract change; the list documents what notification-service emits.
 */
export const MESSAGE_BROKER_FAILURE_REASONS = [
  'CONNECT_FAILED',
  'CONNECTION_CLOSED',
  'CHANNEL_CLOSED',
  'CHECK_TIMEOUT',
  'TOPOLOGY_DECLARE_FAILED',
] as const;

export type MessageBrokerFailureReason =
  (typeof MESSAGE_BROKER_FAILURE_REASONS)[number];

function utcTimestamp(field: string) {
  return z.string().datetime({
    message: `${field} must be an ISO 8601 UTC timestamp (e.g. 2026-11-07T08:00:00.000Z)`,
  });
}

export const MessageBrokerUnavailablePayloadV1Schema = z.object({
  /** Broker identity, e.g. `rabbitmq` (SRS defines a single broker). */
  brokerId: z
    .string()
    .min(1, { message: 'brokerId must be a non-empty string' })
    .max(100, { message: 'brokerId must be at most 100 characters' }),
  /** Name of the service that detected the outage, e.g. `notification-service`. */
  serviceId: z
    .string()
    .min(1, { message: 'serviceId must be a non-empty string' })
    .max(100, { message: 'serviceId must be at most 100 characters' }),
  /** When the outage was CONFIRMED (after the failure threshold), UTC. */
  detectedAt: utcTimestamp('detectedAt'),
  /** Short failure code; never a raw exception message. */
  reason: z
    .string()
    .min(1, { message: 'reason must be a non-empty short code' })
    .max(64, {
      message: 'reason must be a short code of at most 64 characters',
    })
    .regex(/^[A-Z][A-Z0-9_]*$/, {
      message: 'reason must be an UPPER_SNAKE_CASE code, not a message',
    }),
  /** Consecutive failed health checks that confirmed the outage (>= threshold). */
  consecutiveFailures: z
    .number()
    .int({ message: 'consecutiveFailures must be an integer' })
    .positive({ message: 'consecutiveFailures must be >= 1' }),
});

export type MessageBrokerUnavailablePayloadV1 = z.infer<
  typeof MessageBrokerUnavailablePayloadV1Schema
>;

export const MessageBrokerRecoveredPayloadV1Schema = z.object({
  brokerId: z
    .string()
    .min(1, { message: 'brokerId must be a non-empty string' })
    .max(100, { message: 'brokerId must be at most 100 characters' }),
  /** Name of the service reporting the recovery. */
  serviceId: z
    .string()
    .min(1, { message: 'serviceId must be a non-empty string' })
    .max(100, { message: 'serviceId must be at most 100 characters' }),
  /** When connectivity was confirmed restored, UTC. */
  recoveredAt: utcTimestamp('recoveredAt'),
  /** Outage length in milliseconds (recoveredAt - detectedAt). */
  outageMs: z
    .number()
    .int({ message: 'outageMs must be an integer' })
    .nonnegative({ message: 'outageMs must be >= 0' }),
  /** Reconnection attempts made during the outage (0 when none were needed). */
  reconnectAttempts: z
    .number()
    .int({ message: 'reconnectAttempts must be an integer' })
    .nonnegative({ message: 'reconnectAttempts must be >= 0' }),
});

export type MessageBrokerRecoveredPayloadV1 = z.infer<
  typeof MessageBrokerRecoveredPayloadV1Schema
>;

export const MessageBrokerUnavailableV1Definition: EventDefinition<MessageBrokerUnavailablePayloadV1> =
  {
    eventType: 'MessageBrokerUnavailable',
    eventVersion: 1,
    producer: ANY_NEXUS_SERVICE_PRODUCER,
    schema: MessageBrokerUnavailablePayloadV1Schema,
    description:
      'Emitted by any Nexus service when its periodic health check confirms the message broker is unavailable (consecutive failures reached the configured threshold). The event is recorded durably at detection time and published once the broker accepts publishes again, so its timestamp precedes its delivery.',
  };

export const MessageBrokerRecoveredV1Definition: EventDefinition<MessageBrokerRecoveredPayloadV1> =
  {
    eventType: 'MessageBrokerRecovered',
    eventVersion: 1,
    producer: ANY_NEXUS_SERVICE_PRODUCER,
    schema: MessageBrokerRecoveredPayloadV1Schema,
    description:
      'Emitted by any Nexus service when the message broker is confirmed available again after an outage. Always published after the matching MessageBrokerUnavailable of the same outage.',
  };
