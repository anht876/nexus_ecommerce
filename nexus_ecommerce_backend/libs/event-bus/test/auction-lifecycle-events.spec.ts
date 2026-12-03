import { describe, expect, it } from 'vitest';
import {
  AuctionEndedPayloadV1Schema,
  AuctionStartedPayloadV1Schema,
  defaultEventRegistry,
} from '../src/index.js';

const common = {
  auctionId: '30000000-0000-4000-8000-000000000001',
  productId: '20000000-0000-4000-8000-000000000001',
  sellerId: '10000000-0000-4000-8000-000000000001',
};

describe('Auction lifecycle event contracts', () => {
  it('validates AuctionStarted v1 with UTC timestamps', () => {
    expect(
      AuctionStartedPayloadV1Schema.parse({
        ...common,
        startedAt: '2026-11-13T10:00:00.000Z',
      }),
    ).toMatchObject(common);
    expect(
      AuctionStartedPayloadV1Schema.safeParse({
        ...common,
        startedAt: '2026-11-13T10:00:00+07:00',
      }).success,
    ).toBe(false);
  });

  it('validates AuctionEnded v1 with a winning snapshot or no-bid nulls', () => {
    const winning = {
      ...common,
      endedAt: '2026-11-13T12:00:00.000Z',
      winnerId: '10000000-0000-4000-8000-000000000002',
      finalPrice: '115.00',
      currency: 'VND',
    };
    expect(AuctionEndedPayloadV1Schema.parse(winning)).toEqual(winning);
    expect(
      AuctionEndedPayloadV1Schema.parse({
        ...winning,
        winnerId: null,
        finalPrice: null,
      }),
    ).toMatchObject({ winnerId: null, finalPrice: null });
    expect(
      AuctionEndedPayloadV1Schema.safeParse({
        ...winning,
        winnerId: null,
      }).success,
    ).toBe(false);
    expect(
      AuctionEndedPayloadV1Schema.safeParse({
        ...winning,
        currency: 'USD',
      }).success,
    ).toBe(false);
  });

  it('registers both lifecycle events as finalized contracts', () => {
    expect(defaultEventRegistry.get('AuctionStarted', 1)?.stub).not.toBe(true);
    expect(defaultEventRegistry.get('AuctionEnded', 1)?.stub).not.toBe(true);
  });
});
