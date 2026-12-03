import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

export const OrderCreatedPayloadV1Schema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1).optional(),
  buyerUserId: z.string().uuid().optional(),
  totalAmount: z.string().optional(),
  currencyCode: z.string().min(1).optional(),
  shopIds: z.array(z.string().uuid()).optional(),
  items: z
    .array(
      z.object({
        skuId: z.string().min(1),
        productId: z.string().uuid().nullable().optional(),
        sellerId: z.string().uuid().nullable().optional(),
        productName: z.string().nullable().optional(),
        skuCode: z.string().nullable().optional(),
        quantity: z.number().int().positive(),
        lineTotalAmount: z.string(),
      }),
    )
    .optional(),
  source: z
    .object({
      type: z.literal('AUCTION'),
      auctionId: z.string().uuid(),
    })
    .optional(),
});

export type OrderCreatedPayloadV1 = z.infer<typeof OrderCreatedPayloadV1Schema>;

export const OrderCreatedV1Definition: EventDefinition<OrderCreatedPayloadV1> =
  {
    eventType: EVENT_NAMES.ORDER_CREATED,
    eventVersion: 1,
    producer: 'commerce-service',
    schema: OrderCreatedPayloadV1Schema,
    description:
      'Emitted when an order is created, with source metadata for auction orders.',
  };
