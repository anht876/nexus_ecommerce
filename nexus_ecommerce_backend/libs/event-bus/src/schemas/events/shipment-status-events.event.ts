import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

const ShipmentStatusPayloadV1Schema = z.object({
  shipmentId: z.string().uuid(),
  orderId: z.string().min(1),
  status: z.enum([
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'FAILED',
    'RETURNED',
  ]),
  externalStatus: z.string().min(1),
  occurredAt: z.string().datetime(),
});

type ShipmentStatusPayloadV1 = z.infer<typeof ShipmentStatusPayloadV1Schema>;

const definition = (
  eventType: string,
): EventDefinition<ShipmentStatusPayloadV1> => ({
  eventType,
  eventVersion: 1,
  producer: 'fulfillment-service',
  schema: ShipmentStatusPayloadV1Schema,
  description: `Fulfillment shipment status event for ${eventType}.`,
});

export const ShipmentPickedUpV1Definition = definition(
  EVENT_NAMES.SHIPMENT_PICKED_UP,
);
export const ShipmentInTransitV1Definition = definition(
  EVENT_NAMES.SHIPMENT_IN_TRANSIT,
);
export const ShipmentDeliveredV1Definition = definition(
  EVENT_NAMES.SHIPMENT_DELIVERED,
);
export const ShipmentFailedV1Definition = definition(
  EVENT_NAMES.SHIPMENT_FAILED,
);
export const ShipmentReturnedV1Definition = definition(
  EVENT_NAMES.SHIPMENT_RETURNED,
);

export { ShipmentStatusPayloadV1Schema };
export type { ShipmentStatusPayloadV1 };
