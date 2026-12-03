import { identityRequest } from "./authApi";
import type {
  IdentityHealth,
  PenaltyList,
  ReputationDetail,
  SellerApplication,
  SellerApplicationList,
  SellerApplicationStatus,
} from "../types/supportType";
import type {
  AdminReputationMutationResult,
  ApplyPenaltyInput,
  AdjustReputationInput,
  AssociateDisputeInput,
  ResolveDisputeInput,
} from "../types/adminReputationType";

export function listSellerApplications(
  status: SellerApplicationStatus,
  page = 1,
  limit = 10,
): Promise<SellerApplicationList> {
  return identityRequest<SellerApplicationList>({
    method: "GET",
    url: "/admin/seller-upgrade-requests",
    params: { status, page, limit },
  });
}

export function getSellerApplication(
  requestId: string,
): Promise<SellerApplication> {
  return identityRequest<SellerApplication>({
    method: "GET",
    url: `/admin/seller-upgrade-requests/${encodeURIComponent(requestId)}`,
  });
}

export function approveSellerApplication(
  requestId: string,
): Promise<SellerApplication> {
  return identityRequest<SellerApplication>({
    method: "POST",
    url: `/admin/seller-upgrade-requests/${encodeURIComponent(requestId)}/approve`,
  });
}

export function rejectSellerApplication(
  requestId: string,
  reason: string,
): Promise<SellerApplication> {
  const payload = { reason };
  return identityRequest<SellerApplication>({
    method: "POST",
    url: `/admin/seller-upgrade-requests/${encodeURIComponent(requestId)}/reject`,
    data: payload,
  });
}

export function getUserReputationDetail(
  userId: string,
): Promise<ReputationDetail> {
  return identityRequest<ReputationDetail>({
    method: "GET",
    url: `/admin/users/${encodeURIComponent(userId)}/reputation`,
  });
}

export function listUserPenalties(userId: string): Promise<PenaltyList> {
  return identityRequest<PenaltyList>({
    method: "GET",
    url: `/admin/users/${encodeURIComponent(userId)}/penalties`,
  });
}

export function applyUserPenalty(
  userId: string,
  input: ApplyPenaltyInput,
): Promise<AdminReputationMutationResult> {
  const payload = { ...input };
  return identityRequest<AdminReputationMutationResult>({
    method: "POST",
    url: `/admin/users/${encodeURIComponent(userId)}/penalties`,
    data: payload,
  });
}

export function adjustUserReputation(
  userId: string,
  input: AdjustReputationInput,
): Promise<AdminReputationMutationResult> {
  const payload = { ...input };
  return identityRequest<AdminReputationMutationResult>({
    method: "POST",
    url: `/admin/users/${encodeURIComponent(userId)}/reputation-adjustments`,
    data: payload,
  });
}

export function associateRatingDispute(
  ratingId: string,
  input: AssociateDisputeInput,
): Promise<unknown> {
  const payload = { ...input };
  return identityRequest<unknown>({
    method: "POST",
    url: `/admin/ratings/${encodeURIComponent(ratingId)}/disputes`,
    data: payload,
  });
}

export function resolveReputationDispute(
  disputeId: string,
  input: ResolveDisputeInput,
): Promise<unknown> {
  const payload = { ...input };
  return identityRequest<unknown>({
    method: "POST",
    url: `/admin/reputation-disputes/${encodeURIComponent(disputeId)}/resolve`,
    data: payload,
  });
}

export function getIdentityHealth(): Promise<IdentityHealth> {
  return identityRequest<IdentityHealth>({
    method: "GET",
    url: "/admin/system/health",
  });
}
