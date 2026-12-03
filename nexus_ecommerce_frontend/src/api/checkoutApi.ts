import { commerceClient } from "./axiosConfig";
import { getMockCheckoutQuote } from "../commerce/mock/checkout";
import type { ApiEnvelope } from "../types/apiType";
import type {
  CheckoutAddressForm,
  CheckoutConfirmation,
  CheckoutPaymentMethod,
  CheckoutQuote,
  DirectBuyIntent,
  PaymentIntent,
  PaymentStatus,
} from "../types/checkoutType";

function unwrap<T>(payload: T | ApiEnvelope<T>): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    const data = (payload as ApiEnvelope<T>).data;
    if (data !== undefined) return data;
  }
  return payload as T;
}

function idempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

/**
 * Tạo báo giá cho các dòng giỏ hàng đã chọn.
 * `selectedCartItemIds` là bắt buộc: BE chỉ tính tiền những dòng được gửi lên,
 * và chỉ xoá đúng các dòng đó khỏi giỏ sau khi thanh toán thành công.
 */
export async function createCheckoutQuote(
  selectedCartItemIds: string[],
  promotionCode?: string,
): Promise<CheckoutQuote> {
  const code = promotionCode?.trim() ?? "";
  if (import.meta.env.VITE_COMMERCE_MODE === "mock") {
    return getMockCheckoutQuote(selectedCartItemIds, code);
  }
  return createQuote({
    selectedCartItemIds,
    ...(code ? { promotionCode: code } : {}),
  });
}

export async function createDirectBuyQuote(
  directBuy: DirectBuyIntent,
  promotionCode?: string,
): Promise<CheckoutQuote> {
  const code = promotionCode?.trim() ?? "";
  if (import.meta.env.VITE_COMMERCE_MODE === "mock") {
    return getMockCheckoutQuote([], code, directBuy);
  }
  return createQuote({
    directBuy,
    ...(code ? { promotionCode: code } : {}),
  });
}

function createQuote(payload: Record<string, unknown>): Promise<CheckoutQuote> {
  return commerceClient
    .post<CheckoutQuote | ApiEnvelope<CheckoutQuote>>(
      "/checkout/quote",
      payload,
      { headers: { "Idempotency-Key": idempotencyKey() } },
    )
    .then((response) => unwrap(response.data));
}

/** Hủy phiên báo giá chưa xác nhận; BE trả lại lượt dùng mã đã giữ chỗ. */
export async function cancelCheckoutSession(
  checkoutSessionId: string,
): Promise<void> {
  await commerceClient.post(
    `/checkout/${encodeURIComponent(checkoutSessionId)}/cancel`,
    {},
  );
}

export async function confirmCheckout(
  checkoutSessionId: string,
  address: CheckoutAddressForm,
  paymentMethod: CheckoutPaymentMethod,
): Promise<CheckoutConfirmation> {
  const response = await commerceClient.post<
    CheckoutConfirmation | ApiEnvelope<CheckoutConfirmation>
  >(`/checkout/${encodeURIComponent(checkoutSessionId)}/confirm`, {
    address,
    paymentMethod,
  });
  return unwrap(response.data);
}

export async function createPaymentIntent(
  orderId: string,
  paymentMethod: Extract<CheckoutPaymentMethod, "PAYOS">,
): Promise<PaymentIntent> {
  const response = await commerceClient.post<
    PaymentIntent | ApiEnvelope<PaymentIntent>
  >(
    `/orders/${encodeURIComponent(orderId)}/payment-intents`,
    { paymentMethod },
    { headers: { "Idempotency-Key": idempotencyKey() } },
  );
  return unwrap(response.data);
}

export async function getPaymentStatus(
  orderId: string,
): Promise<PaymentStatus> {
  const response = await commerceClient.get<
    PaymentStatus | ApiEnvelope<PaymentStatus>
  >(`/orders/${encodeURIComponent(orderId)}/payment-status`);
  return unwrap(response.data);
}

export async function cancelPayosPayment(
  providerReference: string,
): Promise<unknown> {
  const payload = { reason: "Customer cancelled PayOS payment." };
  const response = await commerceClient.post<ApiEnvelope<unknown> | unknown>(
    `/payments/${encodeURIComponent(providerReference)}/cancel`,
    payload,
  );
  return unwrap(response.data);
}
