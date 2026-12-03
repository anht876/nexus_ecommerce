import type { AxiosRequestConfig } from "axios";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";
import { identityClient } from "./axiosConfig";
import type { ApiEnvelope, IdentityApiError } from "../types/apiType";
import {
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  clearSession,
  getStoredSession,
  getStoredUser,
  hasStoredSession,
  saveSession,
  updateStoredUser,
} from "../store/authStorage";
import type {
  LoginResult,
  PasswordResetRequestResult,
  RegisterInput,
  RegisterResult,
  StoredUser,
  UserProfile,
} from "../types/authType";
export * from "./accountApi";
export * from "./profileApi";
export * from "./reputationApi";
export {
  clearSession,
  getStoredUser,
  hasStoredSession,
  saveSession,
  updateStoredUser,
} from "../store/authStorage";
export type {
  AccountMode,
  AddressInput,
  AddressRequestInput,
  AddressUpdateInput,
  LoginResult,
  PasswordResetRequestResult,
  ProfileGender,
  RegisterInput,
  RegisterResult,
  ReputationRatings,
  ReputationSummary,
  SellerUpgradeRequest,
  StoredUser,
  UpdateProfileInput,
  UserAddress,
  UserProfile,
  UserSession,
} from "../types/authType";

let refreshPromise: Promise<LoginResult> | null = null;

function apiError<T>(
  response: ApiEnvelope<T> | undefined,
  status?: number,
): IdentityApiError {
  const error = new Error(
    getFriendlyErrorMessage(
      response?.error?.message,
      "Không thể hoàn tất thao tác. Vui lòng thử lại.",
    ),
  ) as IdentityApiError;
  error.code = response?.error?.code;
  error.status = status;
  return error;
}

function isLoginResult(value: unknown): value is LoginResult {
  if (!value || typeof value !== "object") return false;
  const result = value as Partial<LoginResult>;
  return Boolean(
    typeof result.accessToken === "string" &&
    typeof result.refreshToken === "string" &&
    result.tokenType === "Bearer" &&
    typeof result.user?.id === "string" &&
    typeof result.user?.email === "string",
  );
}

export async function identityRequest<T>(
  config: AxiosRequestConfig,
  retry = true,
): Promise<T> {
  try {
    const response = await identityClient.request<ApiEnvelope<T>>(config);
    if (response.data.data === undefined) {
      throw apiError(response.data, response.status);
    }
    return response.data.data;
  } catch (error) {
    const status = (error as IdentityApiError).status;
    if (status !== 401 || !retry || !getStoredSession()?.refreshToken) {
      throw error;
    }
    await refreshAccessToken();
    return identityRequest<T>(config, false);
  }
}

async function rotateRefreshToken(): Promise<LoginResult> {
  const session = getStoredSession();
  if (!session?.refreshToken) {
    clearSession();
    throw new Error("Thời gian đăng nhập đã hết. Vui lòng đăng nhập lại.");
  }

  try {
    const payload = { refreshToken: session.refreshToken };
    const response = await identityClient.post<ApiEnvelope<LoginResult>>(
      "/auth/refresh",
      payload,
    );
    const result = response.data.data;
    if (!isLoginResult(result)) {
      throw apiError(response.data, response.status);
    }
    session.storage.setItem(ACCESS_TOKEN_KEY, result.accessToken);
    session.storage.setItem(REFRESH_TOKEN_KEY, result.refreshToken);
    session.storage.setItem("nexus_user", JSON.stringify(result.user));
    return result;
  } catch {
    clearSession();
    throw new Error("Thời gian đăng nhập đã hết. Vui lòng đăng nhập lại.");
  }
}

export function refreshAccessToken(): Promise<LoginResult> {
  if (!refreshPromise) {
    refreshPromise = rotateRefreshToken().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function register(input: RegisterInput): Promise<RegisterResult> {
  try {
    return await identityRequest<RegisterResult>({
      method: "POST",
      url: "/auth/register",
      data: input,
    });
  } catch {
    throw new Error(
      "Đăng ký thất bại. Vui lòng kiểm tra lại thông tin và thử lại.",
    );
  }
}

export async function login(
  username: string,
  password: string,
): Promise<LoginResult> {
  const payload = { username, password };
  const result = await identityRequest<LoginResult>({
    method: "POST",
    url: "/auth/login",
    data: payload,
  });
  if (!isLoginResult(result)) {
    throw new Error("Phản hồi đăng nhập không hợp lệ.");
  }
  return result;
}

export async function logout(): Promise<void> {
  try {
    const session = getStoredSession();
    if (session?.accessToken) {
      const payload = session.refreshToken
        ? { refreshToken: session.refreshToken }
        : {};
      await identityRequest<void>({
        method: "POST",
        url: "/auth/logout",
        data: payload,
      });
    }
  } finally {
    clearSession();
  }
}

export async function requestPasswordReset(
  email: string,
): Promise<PasswordResetRequestResult> {
  try {
    const payload = { email };
    return await identityRequest<PasswordResetRequestResult>({
      method: "POST",
      url: "/auth/forgot-password",
      data: payload,
    });
  } catch {
    throw new Error(
      "Không thể gửi thông tin đặt lại mật khẩu. Vui lòng thử lại sau.",
    );
  }
}

export async function resetPassword(
  email: string,
  newPassword: string,
  resetToken: string,
): Promise<void> {
  try {
    const payload = { email, newPassword, resetToken };
    await identityRequest<{ message: string }>({
      method: "POST",
      url: "/auth/reset-password",
      data: payload,
    });
  } catch {
    throw new Error("Không thể cập nhật mật khẩu. Vui lòng thử lại sau.");
  }
}
