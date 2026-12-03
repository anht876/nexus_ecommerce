import type { z } from 'zod';

/**
 * Metadata and schema definition of an event registered in the Event Registry.
 */
export interface EventDefinition<T = unknown> {
  /**
   * Event type in PascalCase (e.g. 'BidPlaced', 'OrderPaid').
   */
  readonly eventType: string;

  /**
   * Positive integer representing the schema version (1, 2, 3...).
   */
  readonly eventVersion: number;

  /**
   * Producer microservice that owns and emits this event.
   */
  readonly producer: string;

  /**
   * Zod schema used to validate the event payload.
   * Input type is unknown so schemas with .default() / .optional() fields
   * (input type differs from output type T) remain assignable.
   */
  readonly schema: z.ZodType<T, z.ZodTypeDef, unknown>;

  /**
   * Human-readable description of the event business significance.
   */
  readonly description?: string;

  /**
   * Optional deprecation notice if this version is superseded.
   */
  readonly deprecated?: boolean;

  /**
   * Marks a placeholder definition: only the primary object id is validated
   * and extra fields are tolerated. A ticket that emits or consumes this
   * event for the first time must define the real payload, clear this flag
   * and get the change approved.
   */
  readonly stub?: boolean;
}

/**
 * Options when registering an event schema.
 */
export interface RegisterEventOptions {
  /**
   * Allow overwriting an already registered (eventType, eventVersion) definition.
   * Defaults to false to avoid accidental collisions.
   */
  readonly allowOverwrite?: boolean;
}
