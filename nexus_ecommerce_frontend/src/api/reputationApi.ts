import { identityRequest } from "./authApi";
import type {
  ReputationBadges,
  ReputationEligibility,
  ReputationHistory,
  ReputationPrivileges,
  ReputationRatings,
  ReputationSummary,
} from "../types/authType";

export async function getUserReputation(
  userId: string,
): Promise<ReputationSummary> {
  return identityRequest({
    method: "GET",
    url: `/users/${encodeURIComponent(userId)}/reputation`,
  });
}

export async function getUserRatings(
  userId: string,
  page = 1,
  limit = 5,
): Promise<ReputationRatings> {
  return identityRequest({
    method: "GET",
    url: `/users/${encodeURIComponent(userId)}/ratings`,
    params: { page, limit },
  });
}

export async function getReputationHistory(
  userId: string,
  page = 1,
  limit = 5,
): Promise<ReputationHistory> {
  return identityRequest({
    method: "GET",
    url: `/users/${encodeURIComponent(userId)}/reputation/history`,
    params: { page, limit },
  });
}

export async function getReputationBadges(
  userId: string,
): Promise<ReputationBadges> {
  return identityRequest({
    method: "GET",
    url: `/users/${encodeURIComponent(userId)}/reputation/badges`,
  });
}

export async function getReputationEligibility(
  userId: string,
  action: string,
): Promise<ReputationEligibility> {
  return identityRequest({
    method: "GET",
    url: `/users/${encodeURIComponent(userId)}/reputation/eligibility`,
    params: { action },
  });
}

export async function getReputationPrivileges(
  userId: string,
): Promise<ReputationPrivileges> {
  return identityRequest({
    method: "GET",
    url: `/users/${encodeURIComponent(userId)}/reputation/privileges`,
  });
}

export async function submitTransactionRating(
  transactionType: "ORDER" | "AUCTION",
  transactionId: string,
  score: number,
  comment?: string,
): Promise<unknown> {
  const payload = { score, comment };
  return identityRequest({
    method: "POST",
    url: `/transactions/${transactionType}/${encodeURIComponent(transactionId)}/ratings`,
    data: payload,
  });
}
