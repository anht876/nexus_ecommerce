import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Payload schema for BidPlaced event (v1).
 * Emitted when a buyer successfully places a bid on an active auction.
 */
export const BidPlacedPayloadV1Schema = z.object({
  auctionId: z.string().uuid({ message: 'auctionId must be a valid UUID' }),
  bidId: z.string().uuid({ message: 'bidId must be a valid UUID' }),
  bidderId: z.string().uuid({ message: 'bidderId must be a valid UUID' }),
  // Money is a decimal string in payloads (never float), per architecture rules.
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, {
      message: 'amount must be a decimal string (e.g. "500000" or "499.99")',
    })
    .refine((value) => Number(value) > 0, {
      message: 'amount must be positive',
    }),
  placedAt: z
    .string()
    .datetime({ message: 'placedAt must be an ISO 8601 UTC timestamp' }),
  // NEEDS CONFIRMATION: the SRS does not define the currency. Required field,
  // no default value is invented.
  currency: z.string().min(1, { message: 'currency is required' }),
});

export type BidPlacedPayloadV1 = z.infer<typeof BidPlacedPayloadV1Schema>;

export const BidPlacedV1Definition: EventDefinition<BidPlacedPayloadV1> = {
  eventType: EVENT_NAMES.BID_PLACED,
  eventVersion: 1,
  producer: 'auction-service',
  schema: BidPlacedPayloadV1Schema,
  description:
    'Emitted by auction-service when a participant places a valid bid.',
};
