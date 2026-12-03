import { z } from 'zod';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

export const InventoryReservationRequestPayloadV1Schema = z.object({
  orderId: z.string().uuid(),
  checkoutSessionId: z.string().uuid(),
  reservationId: z.string().uuid(),
});

export type InventoryReservationRequestPayloadV1 = z.infer<
  typeof InventoryReservationRequestPayloadV1Schema
>;

export const InventoryReleaseRequestedV1Definition: EventDefinition<InventoryReservationRequestPayloadV1> =
  {
    eventType: 'InventoryReleaseRequested',
    eventVersion: 1,
    producer: 'commerce-service',
    schema: InventoryReservationRequestPayloadV1Schema,
    description:
      'Emitted by commerce-service when a checkout inventory reservation must be released.',
  };

export const InventoryCommitRequestedV1Definition: EventDefinition<InventoryReservationRequestPayloadV1> =
  {
    eventType: 'InventoryCommitRequested',
    eventVersion: 1,
    producer: 'commerce-service',
    schema: InventoryReservationRequestPayloadV1Schema,
    description:
      'Emitted by commerce-service when a paid checkout inventory reservation must be committed.',
  };
