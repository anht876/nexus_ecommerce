import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Payload schema for OrderPaid event (v1).
 * Emitted when an order payment is successfully confirmed.
 */
export const OrderPaidPayloadV1Schema = z.object({
  orderId: z.string().min(1, { message: 'orderId must be non-empty' }),
  buyerId: z.string().uuid({ message: 'buyerId must be a valid UUID' }),
  shippingAddress: z.record(z.string(), z.unknown()).optional(),
  shippingFee: z.string().regex(/^\d+$/).optional(),
  items: z
    .array(
      z.object({
        skuId: z.string().min(1),
        productId: z.string().uuid().nullable().optional(),
        sellerId: z.string().uuid().nullable().optional(),
        quantity: z.number().int().positive(),
        lineTotalAmount: z.string(),
      }),
    )
    .optional(),
  // Money is a decimal string in payloads (never float), per architecture rules.
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, {
      message: 'amount must be a decimal string (e.g. "1500000" or "99.90")',
    })
    .refine((value) => Number(value) > 0, {
      message: 'amount must be positive',
    }),
  // NEEDS CONFIRMATION: the SRS does not define the currency. Required field,
  // no default value is invented.
  currency: z.string().min(1, { message: 'currency is required' }),
  paymentMethod: z.string().min(1, { message: 'paymentMethod is required' }),
  transactionRef: z.string().min(1, { message: 'transactionRef is required' }),
  paidAt: z
    .string()
    .datetime({ message: 'paidAt must be an ISO 8601 UTC timestamp' }),
});

export type OrderPaidPayloadV1 = z.infer<typeof OrderPaidPayloadV1Schema>;

export const OrderPaidV1Definition: EventDefinition<OrderPaidPayloadV1> = {
  eventType: EVENT_NAMES.ORDER_PAID,
  eventVersion: 1,
  producer: 'commerce-service',
  schema: OrderPaidPayloadV1Schema,
  description: 'Emitted by commerce-service when an order payment succeeds.',
};
