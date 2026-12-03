export interface ApiEnvelope<T> {
  data?: T;
  error?: ApiErrorBody | null;
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

export type ApiError = Error & {
  code?: string;
  status?: number;
  details?: Record<string, unknown>;
};

export type IdentityApiError = Error & {
  code?: string;
  status?: number;
};
