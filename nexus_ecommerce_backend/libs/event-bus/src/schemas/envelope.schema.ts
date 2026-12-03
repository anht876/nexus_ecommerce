import { z } from 'zod';
import {
  NEXUS_PRODUCERS,
  isValidProducer,
} from '../constants/producers.constant.js';

/**
 * Base Zod schema for validating the outer event envelope structure.
 */
export const EventEnvelopeSchema = z.object({
  eventId: z.string().uuid({ message: 'eventId must be a valid UUID v4' }),
  eventType: z
    .string()
    .min(2, { message: 'eventType must have at least 2 characters' })
    .regex(/^[A-Z][a-zA-Z0-9]+$/, {
      message: 'eventType must be in PascalCase (e.g. BidPlaced, OrderPaid)',
    }),
  eventVersion: z
    .number()
    .int({ message: 'eventVersion must be an integer' })
    .positive({ message: 'eventVersion must be a positive integer (>= 1)' }),
  producer: z
    .string()
    .min(1, { message: 'producer must be a non-empty string' })
    .refine((value) => isValidProducer(value), {
      message: `producer must be one of the Nexus services: ${NEXUS_PRODUCERS.join(', ')}`,
    }),
  timestamp: z.string().datetime({
    message:
      'timestamp must be a valid ISO 8601 UTC string (e.g. YYYY-MM-DDTHH:mm:ss.sssZ)',
  }),
  traceId: z.string().min(1, { message: 'traceId must be a non-empty string' }),
  payload: z.unknown(),
});

export type RawEventEnvelope = z.infer<typeof EventEnvelopeSchema>;
