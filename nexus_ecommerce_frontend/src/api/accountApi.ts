import { identityRequest } from "./authApi";
import type {
  AccountMode,
  SellerUpgradeRequest,
  UserSession,
} from "../types/authType";

export async function getMySessions(): Promise<{
  items: UserSession[];
  total: number;
  empty: boolean;
}> {
  return identityRequest({
    method: "GET",
    url: "/me/sessions",
  });
}

export async function revokeMySession(sessionId: string): Promise<{
  sessionId: string;
  revoked: boolean;
  currentSession: boolean;
  message: string;
}> {
  return identityRequest({
    method: "DELETE",
    url: `/me/sessions/${encodeURIComponent(sessionId)}`,
  });
}

export async function getActiveMode(): Promise<AccountMode> {
  return identityRequest({
    method: "GET",
    url: "/me/active-mode",
  });
}

export async function setActiveMode(
  mode: "BUYER" | "SELLER",
): Promise<AccountMode> {
  const payload = { mode };
  return identityRequest({
    method: "PATCH",
    url: "/me/active-mode",
    data: payload,
  });
}

export async function getSellerUpgradeRequests(
  status?: SellerUpgradeRequest["status"],
): Promise<{
  items: SellerUpgradeRequest[];
  status: SellerUpgradeRequest["status"] | null;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  empty: boolean;
}> {
  return identityRequest({
    method: "GET",
    url: "/me/seller-upgrade-requests",
    params: status ? { status } : undefined,
  });
}

export async function createSellerUpgradeRequest(
  shopName: string,
  shopDescription?: string,
): Promise<SellerUpgradeRequest> {
  const payload = { shopName, shopDescription };
  return identityRequest({
    method: "POST",
    url: "/me/seller-upgrade-requests",
    data: payload,
  });
}

export async function cancelSellerUpgradeRequest(
  requestId: string,
): Promise<SellerUpgradeRequest> {
  return identityRequest({
    method: "POST",
    url: `/me/seller-upgrade-requests/${encodeURIComponent(requestId)}/cancel`,
  });
}

export async function changeMyPassword(
  newPassword: string,
): Promise<{ message: string }> {
  const payload = { newPassword };
  return identityRequest({
    method: "PATCH",
    url: "/me/password",
    data: payload,
  });
}
