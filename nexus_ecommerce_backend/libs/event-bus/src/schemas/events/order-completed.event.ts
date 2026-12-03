import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

export const OrderCompletedPayloadV1Schema = z.object({
  orderId: z.string().min(1),
  buyerId: z.string().uuid(),
  sellerId: z.string().uuid(),
  completedAt: z.string().datetime(),
});

export type OrderCompletedPayloadV1 = z.infer<
  typeof OrderCompletedPayloadV1Schema
>;

export const OrderCompletedV1Definition: EventDefinition<OrderCompletedPayloadV1> =
  {
    eventType: EVENT_NAMES.ORDER_COMPLETED,
    eventVersion: 1,
    producer: 'commerce-service',
    schema: OrderCompletedPayloadV1Schema,
    description:
      'Commerce order completion fact used by Identity to enable transaction ratings.',
  };
