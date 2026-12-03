import { z } from 'zod';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

const common = { auctionId: z.string().uuid() };
export const AuctionCreatedV1Definition: EventDefinition<
  Record<string, unknown>
> = {
  eventType: 'AuctionCreated',
  eventVersion: 1,
  producer: 'auction-service',
  schema: z.object({
    ...common,
    productId: z.string().uuid(),
    skuId: z.string().uuid(),
    sellerId: z.string().uuid(),
    startingPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
    bidIncrement: z.string().regex(/^\d+(\.\d{1,2})?$/),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    visibility: z.enum(['PUBLIC', 'RESTRICTED']),
  }),
  description: 'Auction creation event emitted when the auction is committed.',
};
export const AuctionScheduledV1Definition: EventDefinition<
  Record<string, unknown>
> = {
  eventType: 'AuctionScheduled',
  eventVersion: 1,
  producer: 'auction-service',
  schema: z.object({
    ...common,
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
  }),
  description:
    'Auction scheduling event emitted when the auction is scheduled.',
};
export const AuctionCancelledV1Definition: EventDefinition<
  Record<string, unknown>
> = {
  eventType: 'AuctionCancelled',
  eventVersion: 1,
  producer: 'auction-service',
  schema: z.object({
    ...common,
    actorId: z.string().uuid(),
    actorType: z.enum(['SELLER', 'ADMIN']),
    cancelledAt: z.string().datetime(),
  }),
  description: 'Auction cancellation event with the responsible actor.',
};
