/**
 * Đặt cọc đấu giá. BE chưa có API (chưa có controller/route cho ví và đặt cọc), nên các kiểu
 * dưới đây là hợp đồng đề xuất, cần chốt lại với BE trước khi bật chế độ `live`.
 */

/** off: ẩn luồng cọc, không chặn trả giá · mock: dữ liệu demo · live: gọi API thật. */
export type AuctionDepositMode = "off" | "mock" | "live";

export type AuctionDepositStatus =
  "NONE" | "PENDING" | "HELD" | "RELEASED" | "FORFEITED";

export interface WalletBalance {
  availableAmount: number;
  currencyCode: string;
}

export interface AuctionDepositInfo {
  auctionId: string;
  /** Số tiền cọc phải giữ cho phiên này. */
  requiredAmount: number;
  status: AuctionDepositStatus;
  heldAt?: string | null;
}

export interface TopUpIntent {
  topUpId: string;
  amount: number;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  /** Có khi phải chuyển sang cổng thanh toán; mock thì không có. */
  paymentUrl?: string;
}
