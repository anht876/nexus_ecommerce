import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

export const ShipmentCreatedPayloadV1Schema = z.object({
  shipmentId: z.string().uuid(),
  orderId: z.string().min(1),
  carrier: z.string().min(1),
  serviceType: z.string().min(1),
  trackingNumber: z.string().min(1),
  providerReference: z.string().min(1),
  status: z.literal('READY_FOR_PICKUP'),
});

export type ShipmentCreatedPayloadV1 = z.infer<
  typeof ShipmentCreatedPayloadV1Schema
>;

export const ShipmentCreatedV1Definition: EventDefinition<ShipmentCreatedPayloadV1> =
  {
    eventType: EVENT_NAMES.SHIPMENT_CREATED,
    eventVersion: 1,
    producer: 'fulfillment-service',
    schema: ShipmentCreatedPayloadV1Schema,
    description:
      'Fulfillment emits this event after a carrier shipment is created.',
  };
