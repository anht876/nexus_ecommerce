import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from "axios";
import type { ApiEnvelope, ApiError } from "../types/apiType";
import { getApiErrorMessage } from "../utils/apiErrorHelpers";

const devUrl = (url: string): string => {
  if (import.meta.env.DEV) return url;
  throw new Error("API base URL must be configured outside development.");
};

const IDENTITY_API_URL =
  import.meta.env.VITE_IDENTITY_API_URL || devUrl("http://localhost:3101");
// Product Catalog and Commerce requests are routed through the API Gateway.
const COMMERCE_API_URL =
  import.meta.env.VITE_COMMERCE_API_URL || devUrl("http://localhost:3000");
const CATALOG_API_URL =
  import.meta.env.VITE_CATALOG_API_URL || COMMERCE_API_URL;
const OPERATIONS_API_URL = COMMERCE_API_URL;
const ACCESS_TOKEN_KEY = "nexus_access_token";

export type { ApiEnvelope, ApiError } from "../types/apiType";

function getAccessToken(): string | null {
  try {
    for (const storage of [
      globalThis.localStorage,
      globalThis.sessionStorage,
    ]) {
      const token = storage.getItem(ACCESS_TOKEN_KEY);
      if (token) return token;
    }
  } catch {
    return null;
  }
  return null;
}

function createClient(baseURL: string, pathPrefix = "/api/v1"): AxiosInstance {
  const client = axios.create({
    baseURL: `${baseURL}${pathPrefix}`,
    headers: {
      "Content-Type": "application/json",
    },
  });

  client.interceptors.request.use((config) => {
    const token = getAccessToken();
    if (token) config.headers.set("Authorization", `Bearer ${token}`);
    if (typeof FormData !== "undefined" && config.data instanceof FormData) {
      config.headers.delete("Content-Type");
    }
    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    (error: AxiosError<ApiEnvelope<unknown>>) => {
      const body = error.response?.data as
        | (ApiEnvelope<unknown> & {
            code?: string;
            message?: string;
            details?: Record<string, unknown>;
          })
        | undefined;
      const nestedError = body?.error;
      const message = getApiErrorMessage(
        nestedError?.message || body?.message,
        "Hiện chưa thể hoàn tất yêu cầu. Vui lòng thử lại sau ít phút.",
      );
      const apiError = new Error(message) as ApiError;
      apiError.code = nestedError?.code || body?.code;
      apiError.status = error.response?.status;
      apiError.details = nestedError?.details || body?.details;
      return Promise.reject(apiError);
    },
  );

  return client;
}

export const identityClient = createClient(IDENTITY_API_URL);
export const commerceClient = createClient(COMMERCE_API_URL, "/api/v1");
export const catalogClient = createClient(CATALOG_API_URL, "/api/v1");
export const operationsClient = createClient(OPERATIONS_API_URL, "/api/v1");

export function withSignal(
  signal?: AbortSignal,
): Pick<AxiosRequestConfig, "signal"> {
  return signal ? { signal } : {};
}
