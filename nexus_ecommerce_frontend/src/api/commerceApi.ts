import { commerceClient } from "./axiosConfig";
import { buildMockVouchers } from "../commerce/mock/vouchers";
import type { ApiEnvelope } from "../types/apiType";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";
import type {
  Cart,
  CommerceApiError as CommerceApiErrorShape,
  CommerceCartResult,
  CommerceErrorOptions,
  CommerceMode,
  Voucher,
} from "../types/commerceType";

const COMMERCE_MODE: CommerceMode =
  import.meta.env.VITE_COMMERCE_MODE === "mock" ? "mock" : "live";
const MOCK_LATENCY_MS = 350;
const GUEST_CART_TOKEN_KEY = "nexus_guest_cart_token";

export class CommerceApiError extends Error {
  code?: string;
  status?: number;
  details?: Record<string, unknown>;

  constructor(message: string, options: CommerceErrorOptions = {}) {
    super(message);
    this.name = "CommerceApiError";
    this.code = options.code;
    this.status = options.status;
    this.details = options.details;
  }
}

export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function readGuestCartToken(): string | null {
  try {
    return localStorage.getItem(GUEST_CART_TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveGuestCartToken(token?: string): void {
  if (!token) return;
  try {
    localStorage.setItem(GUEST_CART_TOKEN_KEY, token);
  } catch {
    // Continue when browser storage is unavailable.
  }
}

export function clearGuestCartToken(): void {
  try {
    localStorage.removeItem(GUEST_CART_TOKEN_KEY);
  } catch {
    // Ignore storage errors after a successful merge.
  }
}

function unwrapCart(
  body: CommerceCartResult | ApiEnvelope<CommerceCartResult>,
): CommerceCartResult {
  if ("data" in body && body.data) return body.data;
  if ("cartId" in body) return body;
  throw new CommerceApiError("Không thể tải giỏ hàng. Vui lòng thử lại sau.");
}

export async function liveCartRequest<T>(
  request: () => Promise<{ data: T; status: number }>,
  mapCart: (result: CommerceCartResult) => Cart,
  retryInvalidGuestToken = true,
): Promise<Cart> {
  try {
    const response = await request();
    const result = unwrapCart(
      response.data as CommerceCartResult | ApiEnvelope<CommerceCartResult>,
    );
    saveGuestCartToken(result.guestCartToken);
    return mapCart(result);
  } catch (error) {
    const apiError = error as CommerceApiErrorShape;
    if (
      apiError.code === "GUEST_CART_TOKEN_INVALID" &&
      retryInvalidGuestToken
    ) {
      clearGuestCartToken();
      return liveCartRequest(request, mapCart, false);
    }
    if (error instanceof CommerceApiError) throw error;
    throw new CommerceApiError(
      getFriendlyErrorMessage(
        error,
        "Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.",
      ),
      {
        code: apiError.code,
        status: apiError.status,
        details: apiError.details,
      },
    );
  }
}

export async function listVouchers(signal?: AbortSignal): Promise<Voucher[]> {
  if (COMMERCE_MODE === "live") {
    const response = await commerceClient.get<ApiEnvelope<Voucher[]>>(
      "/vouchers",
      { signal },
    );
    if (response.data.data) return response.data.data;
    throw new CommerceApiError(
      response.data.error?.message || "Không thể tải dữ liệu.",
    );
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  await wait(MOCK_LATENCY_MS);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  return buildMockVouchers();
}

export {
  addCartLine,
  fetchCart,
  mergeGuestCart,
  removeCartLine,
  updateCartLineQuantity,
} from "./commerceCartApi";
