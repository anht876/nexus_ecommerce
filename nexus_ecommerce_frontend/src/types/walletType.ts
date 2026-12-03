/**
 * Ví người dùng (commerce-service).
 * Số tiền BE trả về dạng chuỗi số nguyên VND để không mất chính xác với số lớn.
 */

export interface WalletBalance {
  availableBalance: string;
  heldBalance: string;
  currencyCode: string;
}

export type TopUpIntentStatus = "CREATING" | "PENDING" | "PAID" | "FAILED";

export interface TopUpStatus {
  topUpIntentId: string;
  amount: string;
  currencyCode: string;
  status: TopUpIntentStatus;
  provider: string;
  paymentReference: string | null;
}

export interface TopUpIntent {
  topUpIntentId: string;
  amount: string;
  currencyCode: string;
  status: TopUpIntentStatus;
  provider: string;
  paymentReference: string | null;
  /** URL cổng thanh toán; chuyển hướng người dùng tới đây để nạp tiền. */
  paymentUrl: string | null;
}
