import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { EventRegistry } from '../src/registry/event.registry.js';
import { UnknownEventError } from '../src/errors/unknown-event.error.js';
import { UnsupportedEventVersionError } from '../src/errors/unsupported-version.error.js';
import {
  EventEnvelopeValidationError,
  EventPayloadValidationError,
} from '../src/errors/event-validation.error.js';
import { EventRegistryError } from '../src/errors/event-registry.error.js';

describe('EventRegistry', () => {
  it('should auto-register default SRS events upon construction', () => {
    const registry = new EventRegistry(true);

    expect(registry.has('BidPlaced', 1)).toBe(true);
    expect(registry.has('Outbid', 1)).toBe(true);
    expect(registry.has('AuctionWon', 1)).toBe(true);
    expect(registry.has('OrderPaid', 1)).toBe(true);
    expect(registry.has('UserRegistered', 1)).toBe(true);
    expect(registry.has('ProductCreated', 1)).toBe(true);
    expect(registry.has('ShipmentCreated', 1)).toBe(true);

    expect(registry.getSupportedVersions('BidPlaced')).toEqual([1]);
    expect(registry.listRegisteredEvents().length).toBeGreaterThanOrEqual(5);
  });

  it('should register a custom event definition and prevent accidental overwrites', () => {
    const registry = new EventRegistry(false);

    const customSchema = z.object({ itemId: z.string() });
    registry.register({
      eventType: 'ItemCreated',
      eventVersion: 1,
      producer: 'catalog-service',
      schema: customSchema,
    });

    expect(registry.has('ItemCreated', 1)).toBe(true);
    expect(registry.getSupportedVersions('ItemCreated')).toEqual([1]);

    // Overwrite without allowOverwrite should throw
    expect(() =>
      registry.register({
        eventType: 'ItemCreated',
        eventVersion: 1,
        producer: 'catalog-service',
        schema: customSchema,
      }),
    ).toThrowError(/already registered/i);

    // Overwrite with allowOverwrite: true should succeed
    expect(() =>
      registry.register(
        {
          eventType: 'ItemCreated',
          eventVersion: 1,
          producer: 'catalog-service',
          schema: customSchema,
        },
        { allowOverwrite: true },
      ),
    ).not.toThrow();
  });

  it('should reject invalid event names or negative versions when registering', () => {
    const registry = new EventRegistry(false);
    const dummySchema = z.object({});

    expect(() =>
      registry.register({
        eventType: 'invalid_snake_case',
        eventVersion: 1,
        producer: 'auction-service',
        schema: dummySchema,
      }),
    ).toThrowError(EventRegistryError);

    expect(() =>
      registry.register({
        eventType: 'ValidName',
        eventVersion: 0,
        producer: 'auction-service',
        schema: dummySchema,
      }),
    ).toThrowError(EventRegistryError);
  });

  describe('createEvent (Publish)', () => {
    const registry = new EventRegistry(true);

    it('validates AuctionCreated v1 with required skuId and rejects invalid payload shapes', () => {
      const auctionCreated = {
        auctionId: '10000000-0000-4000-8000-000000000001',
        productId: '20000000-0000-4000-8000-000000000001',
        skuId: '30000000-0000-4000-8000-000000000001',
        sellerId: '40000000-0000-4000-8000-000000000001',
        startingPrice: '100.00',
        bidIncrement: '10.00',
        startAt: '2026-11-17T10:00:00.000Z',
        endAt: '2026-11-17T11:00:00.000Z',
        visibility: 'PUBLIC',
      };
      const valid = registry.createEvent({
        eventType: 'AuctionCreated',
        eventVersion: 1,
        producer: 'auction-service',
        payload: auctionCreated,
      });
      expect(valid.payload.skuId).toBe(auctionCreated.skuId);

      expect(() =>
        registry.createEvent({
          eventType: 'AuctionCreated',
          eventVersion: 1,
          producer: 'auction-service',
          payload: Object.fromEntries(
            Object.entries(auctionCreated).filter(([key]) => key !== 'skuId'),
          ),
        }),
      ).toThrowError(EventPayloadValidationError);

      expect(() =>
        registry.createEvent({
          eventType: 'AuctionCreated',
          eventVersion: 1,
          producer: 'auction-service',
          payload: { ...auctionCreated, extraField: true },
        }),
      ).toThrowError(EventPayloadValidationError);
    });

    it('should successfully validate and build an envelope for BidPlaced v1', () => {
      const now = new Date().toISOString();
      const envelope = registry.createEvent({
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'auction-service',
        payload: {
          auctionId: '10000000-0000-4000-8000-000000000001',
          bidId: '20000000-0000-4000-8000-000000000001',
          bidderId: '30000000-0000-4000-8000-000000000001',
          amount: '500000',
          placedAt: now,
          currency: 'VND',
        },
      });

      expect(envelope.eventId).toBeDefined();
      expect(envelope.eventType).toBe('BidPlaced');
      expect(envelope.eventVersion).toBe(1);
      expect(envelope.payload.amount).toBe('500000');
      expect(envelope.payload.currency).toBe('VND');
    });

    it('should throw EventPayloadValidationError when required fields are missing on publish', () => {
      expect(() =>
        registry.createEvent({
          eventType: 'BidPlaced',
          eventVersion: 1,
          producer: 'auction-service',
          payload: {
            auctionId: '10000000-0000-4000-8000-000000000001',
            // missing bidId, bidderId, amount, placedAt
          } as unknown as Record<string, unknown>,
        }),
      ).toThrowError(EventPayloadValidationError);
    });

    it('should reject extra arbitrary fields on publish (strict publish)', () => {
      expect(() =>
        registry.createEvent({
          eventType: 'BidPlaced',
          eventVersion: 1,
          producer: 'auction-service',
          payload: {
            auctionId: '10000000-0000-4000-8000-000000000001',
            bidId: '20000000-0000-4000-8000-000000000001',
            bidderId: '30000000-0000-4000-8000-000000000001',
            amount: '500000',
            placedAt: new Date().toISOString(),
            currency: 'VND',
            unauthorizedExtraField: 'dangerous',
          } as unknown as Record<string, unknown>,
        }),
      ).toThrowError(EventPayloadValidationError);
    });

    it('should throw UnknownEventError when trying to publish an unregistered event', () => {
      expect(() =>
        registry.createEvent({
          eventType: 'NonExistentEvent',
          eventVersion: 1,
          producer: 'auction-service',
          payload: {},
        }),
      ).toThrowError(UnknownEventError);
    });

    it('should throw UnsupportedEventVersionError when publishing an unregistered version of a known event', () => {
      expect(() =>
        registry.createEvent({
          eventType: 'BidPlaced',
          eventVersion: 99,
          producer: 'auction-service',
          payload: {},
        }),
      ).toThrowError(UnsupportedEventVersionError);
    });

    it('should throw EventEnvelopeValidationError when publishing with a non-Nexus producer', () => {
      expect(() =>
        registry.createEvent({
          eventType: 'BidPlaced',
          eventVersion: 1,
          producer: 'external-service',
          payload: {
            auctionId: '10000000-0000-4000-8000-000000000001',
            bidId: '20000000-0000-4000-8000-000000000001',
            bidderId: '30000000-0000-4000-8000-000000000001',
            amount: '500000',
            placedAt: new Date().toISOString(),
            currency: 'VND',
          },
        }),
      ).toThrowError(EventEnvelopeValidationError);
    });
  });

  describe('parseEvent (Consume & DLQ Routing)', () => {
    const registry = new EventRegistry(true);

    it('should parse and validate a valid incoming JSON string', () => {
      const rawMessage = JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType: 'OrderPaid',
        eventVersion: 1,
        producer: 'commerce-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-12345',
        payload: {
          orderId: 'ORD-2026-001',
          buyerId: '50000000-0000-4000-8000-000000000001',
          amount: '1500000',
          currency: 'VND',
          paymentMethod: 'STRIPE',
          transactionRef: 'tx_stripe_abc123',
          paidAt: '2026-10-18T08:00:00.000Z',
        },
      });

      const parsed = registry.parseEvent(rawMessage);

      expect(parsed.eventId).toBe('40000000-0000-4000-8000-000000000001');
      expect(parsed.eventType).toBe('OrderPaid');
      expect(parsed.eventVersion).toBe(1);
      expect(parsed.producer).toBe('commerce-service');
      expect((parsed.payload as { orderId: string }).orderId).toBe(
        'ORD-2026-001',
      );
    });

    it('should parse an incoming RabbitMQ Buffer payload', () => {
      const rawMessage = Buffer.from(
        JSON.stringify({
          eventId: '40000000-0000-4000-8000-000000000001',
          eventType: 'UserRegistered',
          eventVersion: 1,
          producer: 'identity-service',
          timestamp: '2026-10-18T08:00:00.000Z',
          traceId: 'trace-12345',
          payload: {
            userId: '60000000-0000-4000-8000-000000000001',
            email: 'buyer01@nexus.local',
            fullName: 'Nguyen Van An',
            registeredAt: '2026-10-18T08:00:00.000Z',
            initialTrustLevel: 'STANDARD',
          },
        }),
        'utf8',
      );

      const parsed = registry.parseEvent(rawMessage);
      expect(parsed.eventType).toBe('UserRegistered');
      expect((parsed.payload as { email: string }).email).toBe(
        'buyer01@nexus.local',
      );
    });

    it('should throw EventRegistryError when JSON parsing fails', () => {
      expect(() => registry.parseEvent('corrupted { json [')).toThrowError(
        /Cannot parse incoming event/i,
      );
    });

    it('should throw EventEnvelopeValidationError when outer envelope is malformed', () => {
      const badEnvelope = JSON.stringify({
        // missing eventId and timestamp
        eventType: 'OrderPaid',
        eventVersion: 1,
        producer: 'commerce-service',
        payload: {},
      });

      expect(() => registry.parseEvent(badEnvelope)).toThrowError(
        EventEnvelopeValidationError,
      );
    });

    it('should throw UnknownEventError (DLQ eligible) when receiving an unknown eventType', () => {
      const unknownEvent = JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType: 'SomeAlienEvent',
        eventVersion: 1,
        producer: 'auction-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-123',
        payload: { something: true },
      });

      try {
        registry.parseEvent(unknownEvent);
        expect.unreachable('Should have thrown UnknownEventError');
      } catch (error) {
        expect(error).toBeInstanceOf(UnknownEventError);
        const err = error as UnknownEventError;
        expect(err.errorCode).toBe('UNKNOWN_EVENT_TYPE');
        expect(err.eventType).toBe('SomeAlienEvent');
        expect(err.isDlqEligible).toBe(true);
      }
    });

    it('should throw UnsupportedEventVersionError (DLQ eligible) when version is unsupported', () => {
      const futureVersionEvent = JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType: 'BidPlaced',
        eventVersion: 5, // currently only v1 is supported
        producer: 'auction-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-123',
        payload: { auctionId: '123' },
      });

      try {
        registry.parseEvent(futureVersionEvent);
        expect.unreachable('Should have thrown UnsupportedEventVersionError');
      } catch (error) {
        expect(error).toBeInstanceOf(UnsupportedEventVersionError);
        const err = error as UnsupportedEventVersionError;
        expect(err.errorCode).toBe('UNSUPPORTED_EVENT_VERSION');
        expect(err.eventVersion).toBe(5);
        expect(err.supportedVersions).toEqual([1]);
        expect(err.isDlqEligible).toBe(true);
      }
    });

    it('should throw EventPayloadValidationError (DLQ eligible) when payload fails schema', () => {
      const invalidPayloadEvent = JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'auction-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-123',
        payload: {
          auctionId: 'not-a-uuid',
          amount: '-50', // not a valid positive decimal string
        },
      });

      try {
        registry.parseEvent(invalidPayloadEvent);
        expect.unreachable('Should have thrown EventPayloadValidationError');
      } catch (error) {
        expect(error).toBeInstanceOf(EventPayloadValidationError);
        const err = error as EventPayloadValidationError;
        expect(err.errorCode).toBe('INVALID_EVENT_PAYLOAD');
        expect(err.issues.length).toBeGreaterThan(0);
        expect(err.isDlqEligible).toBe(true);
      }
    });

    it('should throw EventEnvelopeValidationError (DLQ eligible) when producer is not a Nexus service', () => {
      const badProducerEvent = JSON.stringify({
        eventId: '40000000-0000-4000-8000-000000000001',
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'external-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-123',
        payload: { auctionId: '123' },
      });

      try {
        registry.parseEvent(badProducerEvent);
        expect.unreachable('Should have thrown EventEnvelopeValidationError');
      } catch (error) {
        expect(error).toBeInstanceOf(EventEnvelopeValidationError);
        const err = error as EventEnvelopeValidationError;
        expect(err.isDlqEligible).toBe(true);
      }
    });
  });
});
