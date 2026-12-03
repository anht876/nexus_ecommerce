import { describe, expect, it } from 'vitest';
import {
  PRODUCER_DOMAINS,
  SYSTEM_DOMAIN,
  buildRoutingKey,
  producerDomain,
} from '../src/index.js';

describe('routing key', () => {
  it('should build a {domain}.{EventType} key without a version', () => {
    expect(buildRoutingKey('auction', 'BidPlaced')).toBe('auction.BidPlaced');
  });

  it('should map identity-service to the user domain', () => {
    expect(producerDomain('identity-service')).toBe('user');
  });

  it('should derive the domain from other producers', () => {
    expect(producerDomain('auction-service')).toBe('auction');
    expect(producerDomain('commerce-service')).toBe('commerce');
    expect(producerDomain('fulfillment-service')).toBe('fulfillment');
  });

  it('should fall back to stripping -service for unknown producers', () => {
    expect(producerDomain('some-service')).toBe('some');
  });

  it('should expose the system domain and producer domains map', () => {
    expect(SYSTEM_DOMAIN).toBe('system');
    expect(PRODUCER_DOMAINS['identity-service']).toBe('user');
    expect(PRODUCER_DOMAINS['reporting-service']).toBe('reporting');
  });
});
