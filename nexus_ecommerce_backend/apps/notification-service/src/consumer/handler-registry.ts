import type { NotificationEventHandler } from './event-handler.interface.js';

/**
 * Maps eventType -> handler. Built once at startup from the
 * NOTIFICATION_EVENT_HANDLERS multi-provider; duplicate registrations for the
 * same eventType are a wiring bug and fail fast.
 */
export class NotificationHandlerRegistry {
  private readonly handlers: ReadonlyMap<string, NotificationEventHandler>;

  constructor(handlers: readonly NotificationEventHandler[] = []) {
    const map = new Map<string, NotificationEventHandler>();
    for (const handler of handlers) {
      if (map.has(handler.eventType)) {
        throw new Error(
          `Duplicate notification handler for eventType "${handler.eventType}".`,
        );
      }
      map.set(handler.eventType, handler);
    }
    this.handlers = map;
  }

  get(eventType: string): NotificationEventHandler | undefined {
    return this.handlers.get(eventType);
  }

  has(eventType: string): boolean {
    return this.handlers.has(eventType);
  }

  registeredEventTypes(): string[] {
    return [...this.handlers.keys()];
  }
}
