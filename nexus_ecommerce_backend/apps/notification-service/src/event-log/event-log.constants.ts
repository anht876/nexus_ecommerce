/**
 * NEB-72 event log constants.
 */

/** Catch-all queue declared in the @nexus/rabbitmq topology (NEB-14). */
export const NOTIFICATION_EVENT_LOG_QUEUE = 'notification-service.event-log';

/**
 * Operator recorded on every row: this service. The event source
 * (envelope.producer) is preserved inside the stored message envelope.
 */
export const EVENT_LOG_OPERATOR = 'notification-service';

export const EVENT_LOG_ACTIONS = ['PUBLISH', 'RECEIVE'] as const;
export type EventLogAction = (typeof EVENT_LOG_ACTIONS)[number];

/** Redaction mask, identical to the @nexus/event-bus default. */
export const EVENT_LOG_MASK = '[REDACTED]';
