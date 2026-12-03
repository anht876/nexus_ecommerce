import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

/**
 * Payload schema for UserRegistered event (v1).
 * Emitted when a new user successfully registers in the Identity service.
 * NOTE: Sensitive data like password, raw identity number are explicitly excluded.
 */
export const UserRegisteredPayloadV1Schema = z.object({
  userId: z.string().uuid({ message: 'userId must be a valid UUID' }),
  email: z.string().email({ message: 'email must be a valid email address' }),
  fullName: z
    .string()
    .min(2, { message: 'fullName must have at least 2 characters' }),
  registeredAt: z
    .string()
    .datetime({ message: 'registeredAt must be an ISO 8601 UTC timestamp' }),
  initialTrustLevel: z.string().default('STANDARD'),
});

export type UserRegisteredPayloadV1 = z.infer<
  typeof UserRegisteredPayloadV1Schema
>;

export const UserRegisteredV1Definition: EventDefinition<UserRegisteredPayloadV1> =
  {
    eventType: EVENT_NAMES.USER_REGISTERED,
    eventVersion: 1,
    producer: 'identity-service',
    schema: UserRegisteredPayloadV1Schema,
    description:
      'Emitted by identity-service when a new account is registered.',
  };
