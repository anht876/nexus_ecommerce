import { describe, expect, it } from 'vitest';
import {
  EVENT_NAMES,
  SRS_EVENT_NAMES,
  NEXUS_PRODUCERS,
  EventRegistry,
} from '../src/index.js';

describe('SRS Event Message Table coverage (64 events)', () => {
  const registry = new EventRegistry(true);

  it('lists exactly 64 unique SRS event names', () => {
    expect(SRS_EVENT_NAMES.length).toBe(64);
    expect(new Set(SRS_EVENT_NAMES).size).toBe(64);
  });

  it('has every SRS event name in EVENT_NAMES constants', () => {
    const constantValues = Object.values(EVENT_NAMES);
    for (const name of SRS_EVENT_NAMES) {
      expect(constantValues, `EVENT_NAMES must contain ${name}`).toContain(
        name,
      );
    }
  });

  it('registers v1 of all 64 SRS events in the default registry', () => {
    const missing = SRS_EVENT_NAMES.filter((name) => !registry.has(name, 1));
    expect(missing).toEqual([]);

    const registered = registry.listRegisteredEvents();
    for (const name of SRS_EVENT_NAMES) {
      expect(
        registered.some((e) => e.eventType === name && e.eventVersion === 1),
        `registry must list ${name} v1`,
      ).toBe(true);
    }
  });

  it('every registered stub is marked NEEDS CONFIRMATION or has a finalized schema', () => {
    const finalized = new Set([
      'BidPlaced',
      'Outbid',
      'AuctionWon',
      'AuctionFailed',
      'AuctionPaymentTimeout',
      'AuctionSettled',
      'OrderCreated',
      'OrderPaid',
      'OrderCompleted',
      'UserRegistered',
      'ProductCreated',
      'ProductUpdated',
      'ProductDeleted',
      'ProductStatusChanged',
      'ShipmentCreated',
      'ShipmentPickedUp',
      'ShipmentInTransit',
      'ShipmentDelivered',
      'ShipmentFailed',
      'ShipmentReturned',
      'AuctionCreated',
      'AuctionScheduled',
      'AuctionStarted',
      'AuctionEnded',
      'AuctionCancelled',
      'UserUpdated',
      'UserDeleted',
      'ReputationScoreUpdated',
      'ReputationPenaltyApplied',
      'TrustLevelChanged',
      'SystemConfigUpdated',
      // NEB-77: broker-health contracts finalized.
      'MessageBrokerUnavailable',
      'MessageBrokerRecovered',
    ]);
    for (const name of SRS_EVENT_NAMES) {
      const def = registry.get(name, 1);
      expect(def, `${name} v1 must be registered`).toBeDefined();
      if (!finalized.has(name)) {
        expect(
          def?.description,
          `${name} stub must carry a NEEDS CONFIRMATION note`,
        ).toContain('NEEDS CONFIRMATION');
      }
    }
  });
});

describe('Stub flag on EventDefinition', () => {
  const registry = new EventRegistry(true);

  const FINALIZED_EVENTS = [
    'BidPlaced',
    'Outbid',
    'AuctionWon',
    'AuctionFailed',
    'AuctionPaymentTimeout',
    'AuctionSettled',
    'OrderCreated',
    'OrderPaid',
    'UserRegistered',
    'ProductCreated',
    'ProductUpdated',
    'ProductDeleted',
    'ProductStatusChanged',
    'ShipmentCreated',
    'AuctionCreated',
    'AuctionScheduled',
    'AuctionStarted',
    'AuctionEnded',
    'AuctionCancelled',
    'UserUpdated',
    'UserDeleted',
    'ReputationScoreUpdated',
    'ReputationPenaltyApplied',
    'TrustLevelChanged',
    'SystemConfigUpdated',
    'OrderCompleted',
    'ShipmentPickedUp',
    'ShipmentInTransit',
    'ShipmentDelivered',
    'ShipmentFailed',
    'ShipmentReturned',
    // NEB-77: finalized when notification-service emitted them for real.
    'MessageBrokerUnavailable',
    'MessageBrokerRecovered',
  ];

  it('marks exactly the non-finalized SRS events with stub: true', () => {
    const stubNames = SRS_EVENT_NAMES.filter(
      (name) => registry.get(name, 1)?.stub === true,
    ).sort();

    const expected = SRS_EVENT_NAMES.filter(
      (name) => !FINALIZED_EVENTS.includes(name),
    ).sort();

    expect(stubNames.length).toBe(31);
    expect(stubNames).toEqual(expected);
  });

  it('lists every stub by exact name', () => {
    const stubNames = SRS_EVENT_NAMES.filter(
      (name) => registry.get(name, 1)?.stub === true,
    );
    expect(stubNames).toEqual([
      // User / IAM
      'UserPasswordChanged',
      'UserPasswordReset',
      'UserLoggedIn',
      'UserLoggedOut',
      'UserRoleAssigned',
      // Reputation
      'UserRated',
      // Catalog
      'CategoryCreated',
      'CategoryUpdated',
      'CategoryDeleted',
      // Commerce
      'CartCreated',
      'CartItemAdded',
      'CartItemUpdated',
      'CartItemRemoved',
      'CartExpired',
      'CheckoutStarted',
      'OrderCancelled',
      'OrderPaymentFailed',
      'OrderRefundRequested',
      'OrderRefundCompleted',
      // Auction
      // Fulfillment
      'InventoryChecked',
      'InventoryReserved',
      'InventoryReleased',
      'InventoryCommitted',
      'InventoryAdjusted',
      'InventoryReservationExpired',
      'ShippingQuoteRequested',
      // Notification
      'NotificationCreated',
      'NotificationSent',
      'NotificationFailed',
      // System
      'SystemHealthCheckFailed',
      'SystemHealthCheckRecovered',
    ]);
  });

  it('finalized events are not flagged as stub', () => {
    for (const name of FINALIZED_EVENTS) {
      expect(registry.get(name, 1)?.stub).not.toBe(true);
    }
  });

  it('SystemConfigUpdated retains the system-domain producer marker', () => {
    expect(registry.get('SystemConfigUpdated', 1)?.producer).toBe(
      'any-nexus-service',
    );
  });

  it('System events allow any of the 8 services as envelope producer', () => {
    // The definition producer is the metadata marker, not an envelope value...
    expect(registry.get('MessageBrokerUnavailable', 1)?.producer).toBe(
      'any-nexus-service',
    );
    // ...and every one of the 8 real services passes envelope validation.
    for (const producer of NEXUS_PRODUCERS) {
      const envelope = registry.createEvent({
        eventType: 'MessageBrokerUnavailable',
        eventVersion: 1,
        producer,
        payload: {
          brokerId: 'rabbitmq',
          serviceId: producer,
          detectedAt: '2026-11-07T08:00:00.000Z',
          reason: 'CONNECT_FAILED',
          consecutiveFailures: 3,
        },
      });
      expect(envelope.producer).toBe(producer);
    }
  });

  it('broker-health payloads reject raw error text and non-UTC timestamps (NEB-77)', () => {
    const base = {
      brokerId: 'rabbitmq',
      serviceId: 'notification-service',
      detectedAt: '2026-11-07T08:00:00.000Z',
      reason: 'CONNECT_FAILED',
      consecutiveFailures: 3,
    };
    // A raw exception message is not an UPPER_SNAKE_CASE code.
    expect(() =>
      registry.createEvent({
        eventType: 'MessageBrokerUnavailable',
        eventVersion: 1,
        producer: 'notification-service',
        payload: { ...base, reason: 'connect ECONNREFUSED 10.0.0.5:5672' },
      }),
    ).toThrow();
    // Missing field.
    expect(() =>
      registry.createEvent({
        eventType: 'MessageBrokerUnavailable',
        eventVersion: 1,
        producer: 'notification-service',
        payload: { brokerId: 'rabbitmq', serviceId: 'notification-service' },
      }),
    ).toThrow();

    const recovered = registry.createEvent({
      eventType: 'MessageBrokerRecovered',
      eventVersion: 1,
      producer: 'notification-service',
      payload: {
        brokerId: 'rabbitmq',
        serviceId: 'notification-service',
        recoveredAt: '2026-11-07T08:05:00.000Z',
        outageMs: 300000,
        reconnectAttempts: 7,
      },
    });
    expect(recovered.eventType).toBe('MessageBrokerRecovered');
    expect(() =>
      registry.createEvent({
        eventType: 'MessageBrokerRecovered',
        eventVersion: 1,
        producer: 'notification-service',
        payload: {
          brokerId: 'rabbitmq',
          serviceId: 'notification-service',
          recoveredAt: '2026-11-07T08:05:00+07:00',
          outageMs: -1,
          reconnectAttempts: 7,
        },
      }),
    ).toThrow();
  });
});
