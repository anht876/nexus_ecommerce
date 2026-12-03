import { z } from 'zod';
import { EVENT_NAMES } from '../../constants/event-names.constant.js';
import type { EventDefinition } from '../../interfaces/event-definition.interface.js';

const userId = z.string().uuid();

export const ReputationScoreUpdatedPayloadV1Schema = z.object({
  userId,
  score: z.number(),
  trustLevel: z.string().min(1),
  totalTransactions: z.number().int().nonnegative().optional(),
  successfulTransactions: z.number().int().nonnegative().optional(),
  failedTransactions: z.number().int().nonnegative().optional(),
  successfulAuctions: z.number().int().nonnegative().optional(),
  failedAuctions: z.number().int().nonnegative().optional(),
});
export type ReputationScoreUpdatedPayloadV1 = z.infer<
  typeof ReputationScoreUpdatedPayloadV1Schema
>;
export const ReputationScoreUpdatedV1Definition: EventDefinition<ReputationScoreUpdatedPayloadV1> =
  {
    eventType: EVENT_NAMES.REPUTATION_SCORE_UPDATED,
    eventVersion: 1,
    producer: 'identity-service',
    schema: ReputationScoreUpdatedPayloadV1Schema,
    description:
      'Identity-service reputation projection snapshot emitted after a user reputation score or trust summary changes.',
  };

export const TrustLevelChangedPayloadV1Schema = z.object({
  userId,
  previousTrustLevel: z.string().nullable(),
  trustLevel: z.string().min(1),
  score: z.number(),
});
export type TrustLevelChangedPayloadV1 = z.infer<
  typeof TrustLevelChangedPayloadV1Schema
>;
export const TrustLevelChangedV1Definition: EventDefinition<TrustLevelChangedPayloadV1> =
  {
    eventType: EVENT_NAMES.TRUST_LEVEL_CHANGED,
    eventVersion: 1,
    producer: 'identity-service',
    schema: TrustLevelChangedPayloadV1Schema,
    description:
      'Identity-service trust level transition, carrying the score used for the transition.',
  };

export const ReputationPenaltyAppliedPayloadV1Schema = z.object({
  penaltyId: z.string().uuid(),
  userId,
  scoreDelta: z.number(),
  restrictedActions: z.array(z.string()),
  restrictionUntil: z.string().datetime().nullable().optional(),
});
export type ReputationPenaltyAppliedPayloadV1 = z.infer<
  typeof ReputationPenaltyAppliedPayloadV1Schema
>;
export const ReputationPenaltyAppliedV1Definition: EventDefinition<ReputationPenaltyAppliedPayloadV1> =
  {
    eventType: EVENT_NAMES.REPUTATION_PENALTY_APPLIED,
    eventVersion: 1,
    producer: 'identity-service',
    schema: ReputationPenaltyAppliedPayloadV1Schema,
    description:
      'Identity-service penalty details needed to project action restrictions in Auction.',
  };

export const UserUpdatedPayloadV1Schema = z.object({
  userId,
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'DELETED']),
});
export type UserUpdatedPayloadV1 = z.infer<typeof UserUpdatedPayloadV1Schema>;
export const UserUpdatedV1Definition: EventDefinition<UserUpdatedPayloadV1> = {
  eventType: EVENT_NAMES.USER_UPDATED,
  eventVersion: 1,
  producer: 'identity-service',
  schema: UserUpdatedPayloadV1Schema,
  description:
    'Identity-service account status snapshot after a profile or account update.',
};

export const UserDeletedPayloadV1Schema = z.object({ userId });
export type UserDeletedPayloadV1 = z.infer<typeof UserDeletedPayloadV1Schema>;
export const UserDeletedV1Definition: EventDefinition<UserDeletedPayloadV1> = {
  eventType: EVENT_NAMES.USER_DELETED,
  eventVersion: 1,
  producer: 'identity-service',
  schema: UserDeletedPayloadV1Schema,
  description:
    'Identity-service notification that an account has been deleted or soft-deleted.',
};
