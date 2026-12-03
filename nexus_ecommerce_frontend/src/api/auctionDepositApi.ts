import { commerceClient } from "./axiosConfig";
import {
  createTopUpIntent as createWalletTopUpIntent,
  getWalletBalance as fetchWalletBalance,
} from "./walletApi";
import type { ApiEnvelope } from "../types/apiType";
import type {
  AuctionDepositInfo,
  AuctionDepositMode,
  TopUpIntent,
  WalletBalance,
} from "../types/auctionDepositType";

const rawMode = String(import.meta.env.VITE_AUCTION_DEPOSIT_MODE ?? "")
  .trim()
  .toLowerCase();
/**
 * Mặc định `live` vì backend đã có API ví và đặt cọc. Không cần khai báo
 * biến môi trường vẫn chạy đúng; đặt `off` để ẩn hẳn, `mock` để demo.
 */
export const AUCTION_DEPOSIT_MODE: AuctionDepositMode =
  rawMode === "mock" || rawMode === "off" ? rawMode : "live";

const MOCK_LATENCY_MS = 400;
/**
 * Dữ liệu demo phải khớp cấu hình mặc định của BE, nếu không số tiền hiển thị ở
 * chế độ demo sẽ lệch hẳn so với lúc chạy thật:
 * AUCTION_DEPOSIT_RATE=0.05, AUCTION_DEPOSIT_MIN_AMOUNT=1000,
 * AUCTION_DEPOSIT_MAX_AMOUNT=1000000.
 */
const MOCK_START_BALANCE = 300_000;
const MOCK_DEPOSIT_RATE = 0.05;
const MOCK_DEPOSIT_MIN = 1_000;
const MOCK_DEPOSIT_MAX = 1_000_000;

/** Giống `round(clamp(startingPrice * rate, min, max))` trong auction-service. */
function mockDepositAmount(startingPrice: number): number {
  const raw = startingPrice * MOCK_DEPOSIT_RATE;
  return Math.round(
    Math.max(Math.min(raw, MOCK_DEPOSIT_MAX), MOCK_DEPOSIT_MIN),
  );
}

const mockState = {
  balance: MOCK_START_BALANCE,
  deposits: new Map<string, AuctionDepositInfo>(),
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function unwrap<T>(payload: T | ApiEnvelope<T>): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    const data = (payload as ApiEnvelope<T>).data;
    if (data !== undefined) return data;
  }
  return payload as T;
}

/**
 * BE trả tiền dạng chuỗi và dùng `NOT_PLACED` cho trường hợp chưa đặt cọc,
 * nên đổi về kiểu của FE ở đây.
 */
interface ApiDepositResponse {
  auctionId: string;
  requiredAmount: string | null;
  currencyCode: string;
  status: string;
  deposit: { amount: string; currencyCode: string; createdAt: string } | null;
}

function toDepositInfo(
  auctionId: string,
  payload: ApiDepositResponse,
): AuctionDepositInfo {
  return {
    auctionId: payload.auctionId ?? auctionId,
    requiredAmount: Number(payload.requiredAmount ?? 0),
    status: payload.status === "HELD" ? "HELD" : "NONE",
    heldAt: payload.deposit?.createdAt ?? null,
  };
}

function idempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function mockDeposit(auctionId: string, startingPrice: number) {
  const existing = mockState.deposits.get(auctionId);
  // Lần gọi đầu có thể chạy trước khi tải xong giá khởi điểm (startingPrice = 0).
  // Không giữ lại kết quả 0 đó, nếu không cả phiên sẽ hiển thị 0 đ mãi.
  if (existing && (existing.requiredAmount > 0 || startingPrice <= 0))
    return existing;
  const created: AuctionDepositInfo = {
    auctionId,
    requiredAmount: startingPrice > 0 ? mockDepositAmount(startingPrice) : 0,
    status: existing?.status ?? "NONE",
    heldAt: existing?.heldAt ?? null,
  };
  mockState.deposits.set(auctionId, created);
  return created;
}

export async function getWalletBalance(): Promise<WalletBalance> {
  if (AUCTION_DEPOSIT_MODE === "live") {
    // Ví dùng chung với trang "Ví của tôi"; BE trả số tiền dạng chuỗi.
    const wallet = await fetchWalletBalance();
    return {
      availableAmount: Number(wallet.availableBalance),
      currencyCode: wallet.currencyCode,
    };
  }
  await wait(MOCK_LATENCY_MS);
  return { availableAmount: mockState.balance, currencyCode: "VND" };
}

/** `startingPrice` chỉ dùng cho chế độ mock để tính tiền cọc demo. */
export async function getMyAuctionDeposit(
  auctionId: string,
  startingPrice: number,
): Promise<AuctionDepositInfo> {
  if (AUCTION_DEPOSIT_MODE === "live") {
    const response = await commerceClient.get(
      `/auctions/${encodeURIComponent(auctionId)}/deposit`,
    );
    return toDepositInfo(auctionId, unwrap<ApiDepositResponse>(response.data));
  }
  await wait(MOCK_LATENCY_MS);
  return { ...mockDeposit(auctionId, startingPrice) };
}

export async function createTopUpIntent(amount: number): Promise<TopUpIntent> {
  if (AUCTION_DEPOSIT_MODE === "live") {
    const intent = await createWalletTopUpIntent(amount);
    return {
      topUpId: intent.topUpIntentId,
      amount: Number(intent.amount),
      status:
        intent.status === "PAID"
          ? "SUCCEEDED"
          : intent.status === "FAILED"
            ? "FAILED"
            : "PENDING",
      paymentUrl: intent.paymentUrl ?? undefined,
    };
  }
  await wait(MOCK_LATENCY_MS);
  mockState.balance += amount;
  return { topUpId: idempotencyKey(), amount, status: "SUCCEEDED" };
}

export async function placeAuctionDeposit(
  auctionId: string,
): Promise<AuctionDepositInfo> {
  if (AUCTION_DEPOSIT_MODE === "live") {
    const response = await commerceClient.post(
      `/auctions/${encodeURIComponent(auctionId)}/deposit`,
      {},
      { headers: { "Idempotency-Key": idempotencyKey() } },
    );
    return toDepositInfo(auctionId, unwrap<ApiDepositResponse>(response.data));
  }
  await wait(MOCK_LATENCY_MS);
  const deposit = mockState.deposits.get(auctionId);
  if (!deposit) throw new Error("Không tìm thấy thông tin đặt cọc.");
  if (deposit.status === "HELD") return { ...deposit };
  if (mockState.balance < deposit.requiredAmount) {
    throw new Error("Số dư không đủ để đặt cọc.");
  }
  mockState.balance -= deposit.requiredAmount;
  deposit.status = "HELD";
  deposit.heldAt = new Date().toISOString();
  return { ...deposit };
}
