import { describe, expect, it } from 'vitest';
import type { NotificationEventHandler } from './event-handler.interface.js';
import { NotificationHandlerRegistry } from './handler-registry.js';

function handler(eventType: string): NotificationEventHandler {
  return { eventType, handle: async () => undefined };
}

describe('NotificationHandlerRegistry', () => {
  it('resolves a handler by eventType', () => {
    const registry = new NotificationHandlerRegistry([handler('OrderPaid')]);
    expect(registry.has('OrderPaid')).toBe(true);
    expect(registry.get('OrderPaid')?.eventType).toBe('OrderPaid');
    expect(registry.get('OrderCancelled')).toBeUndefined();
    expect(registry.registeredEventTypes()).toEqual(['OrderPaid']);
  });

  it('defaults to an empty registry', () => {
    const registry = new NotificationHandlerRegistry();
    expect(registry.registeredEventTypes()).toEqual([]);
    expect(registry.get('OrderPaid')).toBeUndefined();
  });

  it('fails fast on duplicate registrations for the same eventType', () => {
    expect(
      () =>
        new NotificationHandlerRegistry([
          handler('OrderPaid'),
          handler('OrderPaid'),
        ]),
    ).toThrow(/Duplicate notification handler for eventType "OrderPaid"/);
  });
});
