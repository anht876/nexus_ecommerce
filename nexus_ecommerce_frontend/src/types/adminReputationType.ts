import type { ReputationDetail } from "./supportType";

export type ApplyPenaltyInput = {
  penaltyType: string;
  reason: string;
  scoreDelta: number;
  restrictedActions: string[];
  restrictionUntil?: string;
};

export type AdjustReputationInput = {
  delta: number;
  reason: string;
};

export type AssociateDisputeInput = {
  externalDisputeId: string;
};

export type ResolveDisputeInput = {
  outcome: "UPHELD" | "REMOVED" | "ADJUSTED";
  resolutionNote: string;
  adjustedScore?: number;
};

export type AdminReputationMutationResult = {
  reputation?: {
    score: number;
    trustLevel: string;
  };
  duplicate?: boolean;
};

export type AdminReputationFallback = {
  mode: "mock";
  reason: string;
  detail: ReputationDetail;
};
