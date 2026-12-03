import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

export const CategoryCreatedPayloadV1Schema = z.object({
  categoryId: z.string().uuid(),
  parentId: z.string().uuid().nullable(),
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(220),
  depth: z.number().int().min(0).max(3),
  occurredAt: z.string().datetime(),
});

export type CategoryCreatedPayloadV1 = z.infer<
  typeof CategoryCreatedPayloadV1Schema
>;

export const CategoryCreatedV1Definition: EventDefinition<CategoryCreatedPayloadV1> =
  {
    eventType: EVENT_NAMES.CATEGORY_CREATED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: CategoryCreatedPayloadV1Schema,
    description:
      'Emitted when a category is created. Consumers can rebuild their category tree from Created + Updated + Deleted events.',
  };

export const CategoryUpdatedPayloadV1Schema = z.object({
  categoryId: z.string().uuid(),
  changedFields: z.array(z.string().min(1).max(120)).min(1).max(50),
  occurredAt: z.string().datetime(),
});

export type CategoryUpdatedPayloadV1 = z.infer<
  typeof CategoryUpdatedPayloadV1Schema
>;

export const CategoryUpdatedV1Definition: EventDefinition<CategoryUpdatedPayloadV1> =
  {
    eventType: EVENT_NAMES.CATEGORY_UPDATED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: CategoryUpdatedPayloadV1Schema,
    description:
      'Emitted when mutable category fields change. Consumers must refetch the category if they cache full attributes.',
  };

export const CategoryDeletedPayloadV1Schema = z.object({
  categoryId: z.string().uuid(),
  occurredAt: z.string().datetime(),
});

export type CategoryDeletedPayloadV1 = z.infer<
  typeof CategoryDeletedPayloadV1Schema
>;

export const CategoryDeletedV1Definition: EventDefinition<CategoryDeletedPayloadV1> =
  {
    eventType: EVENT_NAMES.CATEGORY_DELETED,
    eventVersion: 1,
    producer: 'catalog-service',
    schema: CategoryDeletedPayloadV1Schema,
    description:
      'Emitted when a category is soft-deleted. Consumers must remove it from any active tree.',
  };
