import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Payload schema for AuctionWon event (v1).
 * Emitted when an auction concludes with a winning bidder.
 */
export const AuctionWonPayloadV1Schema = z.object({
  auctionId: z.string().uuid({ message: 'auctionId must be a valid UUID' }),
  settlementId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  skuId: z.string().uuid().optional(),
  quantity: z.number().int().positive().optional(),
  winnerId: z.string().uuid({ message: 'winnerId must be a valid UUID' }),
  sellerId: z.string().uuid({ message: 'sellerId must be a valid UUID' }),
  // Money is a decimal string in payloads (never float), per architecture rules.
  finalPrice: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, {
      message:
        'finalPrice must be a decimal string (e.g. "1500000" or "1499.99")',
    })
    .refine((value) => Number(value) > 0, {
      message: 'finalPrice must be positive',
    }),
  endedAt: z
    .string()
    .datetime({ message: 'endedAt must be an ISO 8601 UTC timestamp' }),
  paymentDeadline: z
    .string()
    .datetime({ message: 'paymentDeadline must be an ISO 8601 UTC timestamp' }),
  // NEEDS CONFIRMATION: the SRS does not define the currency. Required field,
  // no default value is invented.
  currency: z.string().min(1, { message: 'currency is required' }),
});

export type AuctionWonPayloadV1 = z.infer<typeof AuctionWonPayloadV1Schema>;

export const AuctionWonV1Definition: EventDefinition<AuctionWonPayloadV1> = {
  eventType: EVENT_NAMES.AUCTION_WON,
  eventVersion: 1,
  producer: 'auction-service',
  schema: AuctionWonPayloadV1Schema,
  description:
    'Emitted by auction-service when an auction successfully ends with a winner.',
};
