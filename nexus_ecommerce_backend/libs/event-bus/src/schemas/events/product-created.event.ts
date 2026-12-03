import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Stub payload schema for ProductCreated (v1).
 * The catalog-service contract is not finalized yet: the schema only carries the
 * primary object id, and `.passthrough()` tolerates extra fields on consume.
 */
export const ProductCreatedPayloadV1Schema = z
  .object({
    productId: z.string().uuid({ message: 'productId must be a valid UUID' }),
  })
  .passthrough();

export type ProductCreatedPayloadV1 = z.infer<
  typeof ProductCreatedPayloadV1Schema
>;

export const ProductCreatedV1Definition: EventDefinition<ProductCreatedPayloadV1> =
  {
    eventType: EVENT_NAMES.PRODUCT_CREATED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: ProductCreatedPayloadV1Schema,
    description:
      'Stub event emitted by catalog-service when a product is created. NEEDS CONFIRMATION with the owning service team (catalog-service).',
  };
