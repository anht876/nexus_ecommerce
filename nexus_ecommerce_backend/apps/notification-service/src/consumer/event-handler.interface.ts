import type { EntityManager } from 'typeorm';
import type { EventEnvelope } from '@nexus/event-bus';

/**
 * Hook a handler registers while running inside the claim transaction. The
 * consumer executes post-commit hooks ONLY after that transaction committed
 * successfully AND the event was not a duplicate (NEB-73): work that must
 * observe committed rows or perform network I/O (channel dispatch) belongs
 * here, never inside handle().
 *
 * Hook failures never affect the message outcome — the event is already
 * durably handled; recovery of the side effect (e.g. dispatching a PENDING
 * notification) belongs to the retry scheduler (NEB-77).
 */
export type NotificationPostCommitHook = () => Promise<void> | void;

/**
 * Context handed to a notification event handler. The envelope is already
 * parsed and validated by the Event Registry (NEB-13); the manager is the
 * transaction inside which the handler's side effects and the
 * processed_messages claim commit atomically.
 */
export interface NotificationEventContext {
  readonly envelope: EventEnvelope;
  readonly manager: EntityManager;
  /** Hooks to run after the claim transaction commits (may stay empty). */
  readonly postCommitHooks: NotificationPostCommitHook[];
}

/**
 * A handler registered for exactly one eventType. Business handlers arrive in
 * later tickets (event-to-notification rules are NEB-73); NEB-71 provides the
 * framework that dispatches to them.
 */
export interface NotificationEventHandler {
  readonly eventType: string;
  handle(context: NotificationEventContext): Promise<void>;
}

/** Multi-provider injection token for handlers. */
export const NOTIFICATION_EVENT_HANDLERS = 'NOTIFICATION_EVENT_HANDLERS';
