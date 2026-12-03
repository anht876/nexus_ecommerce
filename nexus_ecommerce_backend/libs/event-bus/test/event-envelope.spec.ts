import { describe, expect, it } from 'vitest';
import { buildEventEnvelope } from '../src/utils/envelope.builder.js';
import { EventEnvelopeValidationError } from '../src/errors/event-validation.error.js';

describe('EventEnvelope Builder', () => {
  it('should build a valid envelope with auto-generated eventId, timestamp, and traceId', () => {
    const envelope = buildEventEnvelope({
      eventType: 'BidPlaced',
      eventVersion: 1,
      producer: 'auction-service',
      payload: { bidId: '123' },
    });

    expect(envelope.eventId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(envelope.eventType).toBe('BidPlaced');
    expect(envelope.eventVersion).toBe(1);
    expect(envelope.producer).toBe('auction-service');
    expect(new Date(envelope.timestamp).toISOString()).toBe(envelope.timestamp);
    expect(envelope.traceId).toBeDefined();
    expect(envelope.payload).toEqual({ bidId: '123' });
  });

  it('should preserve custom eventId, timestamp, and traceId when explicitly supplied', () => {
    const customId = '11111111-1111-4111-8111-111111111111';
    const customTime = '2026-10-18T10:00:00.000Z';
    const customTrace =
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

    const envelope = buildEventEnvelope({
      eventId: customId,
      eventType: 'OrderPaid',
      eventVersion: 1,
      producer: 'commerce-service',
      timestamp: customTime,
      traceId: customTrace,
      payload: { orderId: 'ORD-999' },
    });

    expect(envelope.eventId).toBe(customId);
    expect(envelope.timestamp).toBe(customTime);
    expect(envelope.traceId).toBe(customTrace);
  });

  it('should throw EventEnvelopeValidationError when eventId is not a valid UUID', () => {
    expect(() =>
      buildEventEnvelope({
        eventId: 'invalid-non-uuid',
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'auction-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });

  it('should throw EventEnvelopeValidationError when eventType is not PascalCase', () => {
    expect(() =>
      buildEventEnvelope({
        eventType: 'bid_placed_snake_case',
        eventVersion: 1,
        producer: 'auction-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);

    expect(() =>
      buildEventEnvelope({
        eventType: 'camelCaseEvent',
        eventVersion: 1,
        producer: 'auction-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });

  it('should throw EventEnvelopeValidationError when eventVersion is not a positive integer', () => {
    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: 0,
        producer: 'auction-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);

    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: -1,
        producer: 'auction-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);

    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: 1.5,
        producer: 'auction-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });

  it('should throw EventEnvelopeValidationError when timestamp is not valid ISO 8601 UTC', () => {
    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'auction-service',
        timestamp: '18/10/2026 08:00:00',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });

  it('should throw EventEnvelopeValidationError when producer is empty', () => {
    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: '',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });

  it('should throw EventEnvelopeValidationError when producer is not a Nexus service', () => {
    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'external-service',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });

  it('should accept a UTC timestamp with the Z suffix', () => {
    const envelope = buildEventEnvelope({
      eventType: 'BidPlaced',
      eventVersion: 1,
      producer: 'auction-service',
      timestamp: '2026-10-18T13:00:00Z',
      payload: {},
    });

    expect(envelope.timestamp).toBe('2026-10-18T13:00:00Z');
  });

  it('should reject a timestamp with a non-UTC offset', () => {
    expect(() =>
      buildEventEnvelope({
        eventType: 'BidPlaced',
        eventVersion: 1,
        producer: 'auction-service',
        timestamp: '2026-10-18T20:00:00+07:00',
        payload: {},
      }),
    ).toThrowError(EventEnvelopeValidationError);
  });
});
