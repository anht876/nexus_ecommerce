import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Payload schema for Outbid event (v1).
 * Emitted to notify the previously leading bidder that their bid was surpassed.
 */
export const OutbidPayloadV1Schema = z.object({
  auctionId: z.string().uuid({ message: 'auctionId must be a valid UUID' }),
  previousBidderId: z
    .string()
    .uuid({ message: 'previousBidderId must be a valid UUID' }),
  // Money is a decimal string in payloads (never float), per architecture rules.
  previousBidAmount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, {
      message:
        'previousBidAmount must be a decimal string (e.g. "500000" or "499.99")',
    })
    .refine((value) => Number(value) > 0, {
      message: 'previousBidAmount must be positive',
    }),
  newBidAmount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, {
      message:
        'newBidAmount must be a decimal string (e.g. "510000" or "509.99")',
    })
    .refine((value) => Number(value) > 0, {
      message: 'newBidAmount must be positive',
    }),
  outbidAt: z
    .string()
    .datetime({ message: 'outbidAt must be an ISO 8601 UTC timestamp' }),
  // NEEDS CONFIRMATION: the SRS does not define the currency. Required field,
  // no default value is invented.
  currency: z.string().min(1, { message: 'currency is required' }),
});

export type OutbidPayloadV1 = z.infer<typeof OutbidPayloadV1Schema>;

export const OutbidV1Definition: EventDefinition<OutbidPayloadV1> = {
  eventType: EVENT_NAMES.OUTBID,
  eventVersion: 1,
  producer: 'auction-service',
  schema: OutbidPayloadV1Schema,
  description:
    'Emitted by auction-service when the highest bidder is surpassed by a new bid.',
};
