import type { ApiError } from "../types/apiType";
import { walletErrorMessage } from "./walletErrors";

const DEPOSIT_ERRORS: Record<string, string> = {
  AUCTION_NOT_FOUND: "Không tìm thấy phiên đấu giá này.",
  AUCTION_SELLER_CANNOT_DEPOSIT:
    "Người bán không thể đặt cọc trên phiên của chính mình.",
  AUCTION_NOT_ACCEPTING_DEPOSITS:
    "Phiên đã kết thúc nên không nhận đặt cọc nữa.",
  AUCTION_DEPOSIT_NOT_CONFIGURED:
    "Phiên đấu giá này hiện chưa thể nhận tiền đặt cọc. Vui lòng thử lại sau hoặc chọn phiên đấu giá khác.",
  AUCTION_DEPOSIT_AMOUNT_CONFLICT:
    "Tiền cọc của phiên đã thay đổi. Vui lòng tải lại trang.",
  AUCTION_DEPOSIT_NOT_PERSISTED:
    "Đã giữ tiền cọc nhưng chưa ghi nhận xong. Vui lòng thử lại.",
  WALLET_INSUFFICIENT_BALANCE:
    "Số dư ví không đủ để đặt cọc. Vui lòng nạp thêm tiền.",
  IDEMPOTENCY_KEY_INVALID: "Yêu cầu không hợp lệ. Vui lòng thử lại.",
  IDEMPOTENCY_KEY_REUSED: "Yêu cầu này đã được dùng. Vui lòng thử lại.",
};

export function depositErrorMessage(error: unknown): string {
  const code = (error as ApiError | undefined)?.code ?? "";
  if (DEPOSIT_ERRORS[code]) return DEPOSIT_ERRORS[code];
  // Lỗi ví (nạp tiền, cổng thanh toán) dùng chung bảng thông báo của ví.
  return walletErrorMessage(error);
}
