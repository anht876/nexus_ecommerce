import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';
import { ANY_NEXUS_SERVICE_PRODUCER } from './stub-events.event.js';

export const SystemConfigUpdatedPayloadV1Schema = z.object({
  key: z.string().min(1).max(120),
  configValue: z.unknown(),
  updatedBy: z.string().uuid(),
});

export type SystemConfigUpdatedPayloadV1 = z.infer<
  typeof SystemConfigUpdatedPayloadV1Schema
>;

export const SystemConfigUpdatedV1Definition: EventDefinition<SystemConfigUpdatedPayloadV1> =
  {
    eventType: EVENT_NAMES.SYSTEM_CONFIG_UPDATED,
    eventVersion: 1,
    producer: ANY_NEXUS_SERVICE_PRODUCER,
    schema: SystemConfigUpdatedPayloadV1Schema,
    description:
      'Emitted when an administrator updates a system configuration value. The current producer is identity-service; the SRS permits any Nexus service.',
  };
