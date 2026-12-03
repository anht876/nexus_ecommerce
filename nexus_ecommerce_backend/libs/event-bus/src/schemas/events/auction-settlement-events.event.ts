import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

const uuid = z.string().uuid();
const timestamp = z.string().datetime();
const money = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/)
  .refine((value) => Number(value) > 0);

export const AuctionFailedPayloadV1Schema = z.object({
  auctionId: uuid,
  productId: uuid,
  sellerId: uuid,
  endedAt: timestamp,
  reasonCode: z.literal('NO_VALID_BIDS'),
});

export type AuctionFailedPayloadV1 = z.infer<
  typeof AuctionFailedPayloadV1Schema
>;

export const AuctionFailedV1Definition: EventDefinition<AuctionFailedPayloadV1> =
  {
    eventType: EVENT_NAMES.AUCTION_FAILED,
    eventVersion: 1,
    producer: 'auction-service',
    schema: AuctionFailedPayloadV1Schema,
    description: 'Emitted when an auction ends without a valid bid.',
  };

export const AuctionSettledPayloadV1Schema = z
  .object({
    auctionId: uuid,
    settlementId: uuid,
    settledAt: timestamp,
    outcome: z.enum(['WON', 'FAILED']),
    winnerId: uuid.nullable(),
    finalPrice: money.nullable(),
    currency: z.literal('VND'),
  })
  .refine(
    (payload) =>
      (payload.outcome === 'WON') ===
      (payload.winnerId !== null && payload.finalPrice !== null),
    'Winner and final price must be present only for successful settlements.',
  );

export type AuctionSettledPayloadV1 = z.infer<
  typeof AuctionSettledPayloadV1Schema
>;

export const AuctionSettledV1Definition: EventDefinition<AuctionSettledPayloadV1> =
  {
    eventType: EVENT_NAMES.AUCTION_SETTLED,
    eventVersion: 1,
    producer: 'auction-service',
    schema: AuctionSettledPayloadV1Schema,
    description: 'Emitted after an auction outcome is durably settled.',
  };

export const AuctionPaymentTimeoutPayloadV1Schema = z.object({
  auctionId: uuid,
  settlementId: uuid,
  orderId: z.string().min(1).nullable(),
  winnerId: uuid,
  paymentDeadline: timestamp,
  timedOutAt: timestamp,
  penaltyScore: z.literal(10),
});

export type AuctionPaymentTimeoutPayloadV1 = z.infer<
  typeof AuctionPaymentTimeoutPayloadV1Schema
>;

export const AuctionPaymentTimeoutV1Definition: EventDefinition<AuctionPaymentTimeoutPayloadV1> =
  {
    eventType: EVENT_NAMES.AUCTION_PAYMENT_TIMEOUT,
    eventVersion: 1,
    producer: 'auction-service',
    schema: AuctionPaymentTimeoutPayloadV1Schema,
    description:
      'Emitted when the winner has not paid before the settlement deadline.',
  };
