import { describe, expect, it } from 'vitest';
import {
  EventEnvelopeSchema,
  NEXUS_PRODUCERS,
  isValidProducer,
  UnknownEventError,
  EventEnvelopeValidationError,
  EventPayloadValidationError,
  EventRegistry,
} from '../src/index.js';

/**
 * Executable evidence for the NEB-13 envelope contract guarantees:
 * 1. timestamp accepts UTC "Z" only;
 * 2. producer accepts exactly the 8 Nexus service names;
 * 3. unknown-event and validation errors are DLQ-eligible permanent errors.
 */

function envelopeWith(overrides: Record<string, unknown>) {
  return {
    eventId: '40000000-0000-4000-8000-000000000001',
    eventType: 'BidPlaced',
    eventVersion: 1,
    producer: 'auction-service',
    timestamp: '2026-10-18T08:00:00.000Z',
    traceId: 'trace-1',
    payload: {},
    ...overrides,
  };
}

describe('Contract evidence: timestamp is UTC (Z) only', () => {
  it('accepts an ISO 8601 timestamp ending in Z', () => {
    const result = EventEnvelopeSchema.safeParse(
      envelopeWith({ timestamp: '2026-10-18T08:00:00.000Z' }),
    );
    expect(result.success).toBe(true);
  });

  it('rejects a timestamp with a non-UTC offset (+07:00)', () => {
    const result = EventEnvelopeSchema.safeParse(
      envelopeWith({ timestamp: '2026-10-18T15:00:00.000+07:00' }),
    );
    expect(result.success).toBe(false);
  });

  it('rejects a local timestamp without any zone designator', () => {
    const result = EventEnvelopeSchema.safeParse(
      envelopeWith({ timestamp: '2026-10-18T08:00:00.000' }),
    );
    expect(result.success).toBe(false);
  });
});

describe('Contract evidence: producer limited to the 8 Nexus services', () => {
  it('accepts exactly the 8 service names in apps/', () => {
    expect(NEXUS_PRODUCERS.length).toBe(8);
    expect([...NEXUS_PRODUCERS].sort()).toEqual(
      [
        'api-gateway',
        'auction-service',
        'catalog-service',
        'commerce-service',
        'fulfillment-service',
        'identity-service',
        'notification-service',
        'reporting-service',
      ].sort(),
    );
    for (const producer of NEXUS_PRODUCERS) {
      expect(isValidProducer(producer)).toBe(true);
    }
  });

  it('rejects unknown producers at envelope level', () => {
    expect(isValidProducer('external-service')).toBe(false);
    expect(isValidProducer('any-nexus-service')).toBe(false);
    const result = EventEnvelopeSchema.safeParse(
      envelopeWith({ producer: 'external-service' }),
    );
    expect(result.success).toBe(false);
  });
});

describe('Contract evidence: permanent errors are DLQ-eligible', () => {
  it('UnknownEventError.isDlqEligible is true', () => {
    const error = new UnknownEventError('GhostEvent', 'event-id-1');
    expect(error.isDlqEligible).toBe(true);
    expect(error.errorCode).toBe('UNKNOWN_EVENT_TYPE');
  });

  it('EventValidationError family (envelope + payload) isDlqEligible is true', () => {
    const envelopeError = new EventEnvelopeValidationError([]);
    expect(envelopeError.isDlqEligible).toBe(true);
    expect(envelopeError.errorCode).toBe('INVALID_EVENT_ENVELOPE');

    const payloadError = new EventPayloadValidationError('BidPlaced', 1, []);
    expect(payloadError.isDlqEligible).toBe(true);
    expect(payloadError.errorCode).toBe('INVALID_EVENT_PAYLOAD');
  });

  it('registry throws DLQ-eligible errors for unknown event and bad payload', () => {
    const registry = new EventRegistry(true);

    try {
      registry.parseEvent(
        envelopeWith({ eventType: 'GhostEvent' }) as Record<string, unknown>,
      );
      expect.unreachable('Should have thrown UnknownEventError');
    } catch (error) {
      expect(error).toBeInstanceOf(UnknownEventError);
      expect((error as UnknownEventError).isDlqEligible).toBe(true);
    }

    try {
      registry.parseEvent(
        envelopeWith({
          payload: { auctionId: 'not-a-uuid' },
        }) as Record<string, unknown>,
      );
      expect.unreachable('Should have thrown EventPayloadValidationError');
    } catch (error) {
      expect(error).toBeInstanceOf(EventPayloadValidationError);
      expect((error as EventPayloadValidationError).isDlqEligible).toBe(true);
    }
  });
});

describe('Contract evidence: money fields are decimal strings, never float', () => {
  const registry = new EventRegistry(true);

  const outbidPayload = {
    auctionId: '10000000-0000-4000-8000-000000000001',
    previousBidderId: '30000000-0000-4000-8000-000000000001',
    previousBidAmount: '500000',
    newBidAmount: '510000.5',
    outbidAt: '2026-10-18T08:00:00.000Z',
    currency: 'VND',
  };

  it('accepts Outbid v1 with decimal-string amounts', () => {
    const envelope = registry.createEvent({
      eventType: 'Outbid',
      eventVersion: 1,
      producer: 'auction-service',
      payload: outbidPayload,
    });
    expect(envelope.payload.previousBidAmount).toBe('500000');
    expect(envelope.payload.newBidAmount).toBe('510000.5');
  });

  it('rejects numeric (float) amounts in Outbid v1', () => {
    expect(() =>
      registry.createEvent({
        eventType: 'Outbid',
        eventVersion: 1,
        producer: 'auction-service',
        payload: {
          ...outbidPayload,
          previousBidAmount: 500000,
          newBidAmount: 510000.5,
        } as unknown as Record<string, unknown>,
      }),
    ).toThrowError(EventPayloadValidationError);
  });

  it('rejects more than 2 decimal places', () => {
    expect(() =>
      registry.createEvent({
        eventType: 'Outbid',
        eventVersion: 1,
        producer: 'auction-service',
        payload: {
          ...outbidPayload,
          newBidAmount: '510000.555',
        },
      }),
    ).toThrowError(EventPayloadValidationError);
  });

  it('requires currency on Outbid v1 (no default)', () => {
    const { currency: _removed, ...withoutCurrency } = outbidPayload;
    expect(() =>
      registry.createEvent({
        eventType: 'Outbid',
        eventVersion: 1,
        producer: 'auction-service',
        payload: withoutCurrency as unknown as Record<string, unknown>,
      }),
    ).toThrowError(EventPayloadValidationError);
  });
});
