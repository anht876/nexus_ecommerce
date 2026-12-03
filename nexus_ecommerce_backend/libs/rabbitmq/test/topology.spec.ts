import { describe, expect, it } from 'vitest';
import {
  CONSUMER_TOPOLOGY,
  CRITICAL_RETRY_PROFILE,
  DEFAULT_RETRY_PROFILE,
  delayLabel,
  dlqQueue,
  dlxExchange,
  loadRabbitMQConfig,
  retryExchange,
  retryQueue,
} from '../src/index.js';

describe('RabbitMQ topology (unit)', () => {
  it('should format human-readable delay labels', () => {
    expect(delayLabel(1000)).toBe('1s');
    expect(delayLabel(5000)).toBe('5s');
    expect(delayLabel(30000)).toBe('30s');
    expect(delayLabel(120000)).toBe('2m');
    expect(delayLabel(600000)).toBe('10m');
    expect(delayLabel(500)).toBe('500ms');
  });

  it('should build per-queue naming helpers', () => {
    expect(retryExchange('notification-service.events')).toBe(
      'notification-service.events.retry',
    );
    expect(retryQueue('notification-service.events', 5000)).toBe(
      'notification-service.events.retry.5s',
    );
    expect(dlxExchange('notification-service.events')).toBe(
      'notification-service.events.dlx',
    );
    expect(dlqQueue('notification-service.events')).toBe(
      'notification-service.events.dlq',
    );
  });

  it('should expose default and critical retry profiles', () => {
    expect(DEFAULT_RETRY_PROFILE.delaysMs).toEqual([1000, 5000, 30000]);
    expect(CRITICAL_RETRY_PROFILE.delaysMs).toEqual([
      1000, 5000, 30000, 120000, 600000,
    ]);
  });

  it('should declare explicit (non-wildcard) bindings except the catch-all queue', () => {
    for (const consumer of CONSUMER_TOPOLOGY) {
      expect(consumer.queue).toBeTruthy();
      expect(consumer.routingKeys.length).toBeGreaterThan(0);
      expect(consumer.retryProfile.delaysMs.length).toBeGreaterThan(0);

      for (const key of consumer.routingKeys) {
        if (key === '#') {
          expect(consumer.queue).toBe('notification-service.event-log');
        } else {
          // {domain}.{EventType}: no AMQP wildcards, single dot separator.
          expect(key).toMatch(/^[a-z]+\.[A-Z][A-Za-z]+$/);
        }
      }
    }
  });

  it('routes Identity eligibility events to their dedicated Auction queue', () => {
    const projection = CONSUMER_TOPOLOGY.find(
      (consumer) => consumer.queue === 'auction-service.eligibility',
    );
    expect(projection?.routingKeys).toEqual([
      'user.ReputationScoreUpdated',
      'user.TrustLevelChanged',
      'user.ReputationPenaltyApplied',
      'user.UserUpdated',
      'user.UserDeleted',
      'system.SystemConfigUpdated',
    ]);
    expect(
      CONSUMER_TOPOLOGY.find(
        (consumer) => consumer.queue === 'auction-service.events',
      )?.routingKeys,
    ).not.toContain('user.ReputationScoreUpdated');
  });

  it('should read config from env with defaults', () => {
    expect(loadRabbitMQConfig({}).url).toBe(
      'amqp://guest:guest@localhost:5672',
    );
    expect(loadRabbitMQConfig({}).prefetch).toBe(10);
    expect(loadRabbitMQConfig({ RABBITMQ_PREFETCH: '5' }).prefetch).toBe(5);
    expect(
      loadRabbitMQConfig({ RABBITMQ_RETRY_DELAYS_MS: '100,200,300' })
        .retryDelaysMs,
    ).toEqual([100, 200, 300]);
    expect(
      loadRabbitMQConfig({ RABBITMQ_RETRY_DELAYS_MS: '100,200,300' })
        .maxRetries,
    ).toBe(3);
  });
});
