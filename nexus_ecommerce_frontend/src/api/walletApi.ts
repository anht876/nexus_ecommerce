import { commerceClient } from "./axiosConfig";
import type { ApiEnvelope } from "../types/apiType";
import type {
  TopUpIntent,
  TopUpStatus,
  WalletBalance,
} from "../types/walletType";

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

export async function getWalletBalance(
  signal?: AbortSignal,
): Promise<WalletBalance> {
  const response = await commerceClient.get<
    WalletBalance | ApiEnvelope<WalletBalance>
  >("/me/wallet", { signal });
  return unwrap(response.data);
}

/**
 * Tạo yêu cầu nạp tiền. BE nhận số tiền dạng chuỗi số nguyên dương VND và bắt
 * buộc `Idempotency-Key`. Số dư chỉ tăng sau khi cổng thanh toán gửi webhook
 * thành công, nên FE không tự cộng tiền.
 *
 * Mỗi số tiền là một yêu cầu mới nên dùng key mới; gửi lại cùng key với số tiền
 * khác sẽ bị BE từ chối (`IDEMPOTENCY_KEY_REUSED`).
 */
export async function getTopUpStatus(
  topUpIntentId: string,
  signal?: AbortSignal,
): Promise<TopUpStatus> {
  const response = await commerceClient.get<
    TopUpStatus | ApiEnvelope<TopUpStatus>
  >(`/wallet/top-up-intents/${encodeURIComponent(topUpIntentId)}`, { signal });
  return unwrap(response.data);
}

export async function createTopUpIntent(
  amount: number,
  key: string = idempotencyKey(),
): Promise<TopUpIntent> {
  const response = await commerceClient.post<
    TopUpIntent | ApiEnvelope<TopUpIntent>
  >(
    "/wallet/top-up-intents",
    { amount: String(Math.trunc(amount)) },
    { headers: { "Idempotency-Key": key } },
  );
  return unwrap(response.data);
}
