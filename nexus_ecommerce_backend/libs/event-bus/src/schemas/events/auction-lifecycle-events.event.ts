import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

const auctionId = z.string().uuid();
const productId = z.string().uuid();
const sellerId = z.string().uuid();
const utcTimestamp = z.string().datetime();
const money = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/)
  .refine((value) => Number(value) > 0);

export const AuctionStartedPayloadV1Schema = z.object({
  auctionId,
  productId,
  sellerId,
  startedAt: utcTimestamp,
});

export type AuctionStartedPayloadV1 = z.infer<
  typeof AuctionStartedPayloadV1Schema
>;

export const AuctionStartedV1Definition: EventDefinition<AuctionStartedPayloadV1> =
  {
    eventType: EVENT_NAMES.AUCTION_STARTED,
    eventVersion: 1,
    producer: 'auction-service',
    schema: AuctionStartedPayloadV1Schema,
    description: 'Emitted when a scheduled auction becomes active.',
  };

export const AuctionEndedPayloadV1Schema = z
  .object({
    auctionId,
    productId,
    sellerId,
    endedAt: utcTimestamp,
    winnerId: z.string().uuid().nullable(),
    finalPrice: money.nullable(),
    currency: z.literal('VND'),
  })
  .refine(
    (payload) => (payload.winnerId === null) === (payload.finalPrice === null),
    'winnerId and finalPrice must either both be null or both be present.',
  );

export type AuctionEndedPayloadV1 = z.infer<typeof AuctionEndedPayloadV1Schema>;

export const AuctionEndedV1Definition: EventDefinition<AuctionEndedPayloadV1> =
  {
    eventType: EVENT_NAMES.AUCTION_ENDED,
    eventVersion: 1,
    producer: 'auction-service',
    schema: AuctionEndedPayloadV1Schema,
    description:
      'Emitted when an active auction ends, including the winning bid snapshot when present.',
  };
