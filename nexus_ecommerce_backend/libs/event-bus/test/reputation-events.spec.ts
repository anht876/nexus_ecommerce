import { describe, expect, it } from 'vitest';
import { defaultEventRegistry } from '../src/index.js';

describe('Identity eligibility event contracts', () => {
  it('finalizes the five v1 event contracts used by Auction', () => {
    for (const eventType of [
      'ReputationScoreUpdated',
      'TrustLevelChanged',
      'ReputationPenaltyApplied',
      'UserUpdated',
      'UserDeleted',
    ]) {
      expect(defaultEventRegistry.get(eventType, 1)?.stub).not.toBe(true);
    }
  });

  it('accepts the Identity reputation score payload and rejects invalid scores', () => {
    const payload = {
      userId: '10000000-0000-4000-8000-000000000001',
      score: 55,
      trustLevel: 'STANDARD',
    };
    expect(
      defaultEventRegistry.createEvent({
        eventType: 'ReputationScoreUpdated',
        eventVersion: 1,
        producer: 'identity-service',
        payload,
      }).payload,
    ).toEqual(payload);
    expect(() =>
      defaultEventRegistry.createEvent({
        eventType: 'ReputationScoreUpdated',
        eventVersion: 1,
        producer: 'identity-service',
        payload: { ...payload, score: '55' },
      }),
    ).toThrow();
  });

  it('does not permit sensitive fields in account status events', () => {
    expect(() =>
      defaultEventRegistry.createEvent({
        eventType: 'UserUpdated',
        eventVersion: 1,
        producer: 'identity-service',
        payload: {
          userId: '10000000-0000-4000-8000-000000000001',
          status: 'ACTIVE',
          email: 'person@example.test',
        },
      }),
    ).toThrow();
  });

  it('validates Identity policy updates used by Auction', () => {
    const event = defaultEventRegistry.createEvent({
      eventType: 'SystemConfigUpdated',
      eventVersion: 1,
      producer: 'identity-service',
      payload: {
        key: 'MIN_REPUTATION_TO_BID',
        configValue: 45,
        updatedBy: '10000000-0000-4000-8000-000000000002',
      },
    });
    expect(event.payload).toEqual({
      key: 'MIN_REPUTATION_TO_BID',
      configValue: 45,
      updatedBy: '10000000-0000-4000-8000-000000000002',
    });
    expect(event.producer).toBe('identity-service');
  });
});
