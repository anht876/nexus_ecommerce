import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

const ProductStatusEnum = z.enum(['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED']);

/**
 * Payload contract for ProductCreated v1.
 * Promotion from stub → finalized is expected per libs/event-bus/README.md:
 * the ticket that first emits an event must define the real payload.
 */
export const ProductCreatedPayloadV1Schema = z.object({
  productId: z.string().uuid(),
  sellerId: z.string().uuid().nullable(),
  categoryId: z.string().uuid().nullable(),
  brand: z.string().max(200).nullable(),
  name: z.string().min(2).max(400),
  slug: z.string().min(1).max(440),
  status: ProductStatusEnum,
  occurredAt: z.string().datetime(),
});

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
      'Emitted by catalog-service when a product is created. Consumers should use this to seed their projection; on duplicate delivery dedupe by eventId and let the later occurredAt win.',
  };

export const ProductUpdatedPayloadV1Schema = z.object({
  productId: z.string().uuid(),
  changedFields: z.array(z.string().min(1).max(120)).min(1).max(50),
  occurredAt: z.string().datetime(),
});

export type ProductUpdatedPayloadV1 = z.infer<
  typeof ProductUpdatedPayloadV1Schema
>;

export const ProductUpdatedV1Definition: EventDefinition<ProductUpdatedPayloadV1> =
  {
    eventType: EVENT_NAMES.PRODUCT_UPDATED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: ProductUpdatedPayloadV1Schema,
    description:
      'Emitted when mutable product fields change (name, slug, description, categoryId, brand). Consumers must refetch the full product to obtain new values; changedFields is an optimization hint only.',
  };

export const ProductDeletedPayloadV1Schema = z.object({
  productId: z.string().uuid(),
  occurredAt: z.string().datetime(),
});

export type ProductDeletedPayloadV1 = z.infer<
  typeof ProductDeletedPayloadV1Schema
>;

export const ProductDeletedV1Definition: EventDefinition<ProductDeletedPayloadV1> =
  {
    eventType: EVENT_NAMES.PRODUCT_DELETED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: ProductDeletedPayloadV1Schema,
    description:
      'Emitted when a product is soft-deleted. Consumers must exclude this product from any active view.',
  };

export const ProductStatusChangedPayloadV1Schema = z.object({
  productId: z.string().uuid(),
  oldStatus: ProductStatusEnum,
  newStatus: ProductStatusEnum,
  sellerId: z.string().uuid().nullable(),
  changedBy: z.string().uuid().nullable(),
  reason: z.string().max(500).nullable(),
  occurredAt: z.string().datetime(),
});

export type ProductStatusChangedPayloadV1 = z.infer<
  typeof ProductStatusChangedPayloadV1Schema
>;

export const ProductStatusChangedV1Definition: EventDefinition<ProductStatusChangedPayloadV1> =
  {
    eventType: EVENT_NAMES.PRODUCT_STATUS_CHANGED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: ProductStatusChangedPayloadV1Schema,
    description:
      'Emitted when a product transitions between DRAFT/ACTIVE/INACTIVE/ARCHIVED. Replaces the pre-finalization catalog.product.status_changed event.',
  };
