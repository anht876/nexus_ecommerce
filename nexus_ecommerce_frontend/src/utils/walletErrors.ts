import type { ApiError } from "../types/apiType";
import { getFriendlyErrorMessage } from "./apiErrorHelpers";

const WALLET_ERRORS: Record<string, string> = {
  AUTH_TOKEN_REQUIRED: "Vui lòng đăng nhập để sử dụng ví.",
  WALLET_TOP_UP_AMOUNT_INVALID:
    "Số tiền nạp phải là số nguyên dương (đơn vị VND).",
  IDEMPOTENCY_KEY_REUSED:
    "Yêu cầu nạp tiền này đã được dùng với số tiền khác. Vui lòng thử lại.",
  WALLET_TOP_UP_INTENT_IN_PROGRESS:
    "Yêu cầu nạp tiền trước đó đang được xử lý. Vui lòng đợi một chút.",
  WALLET_TOP_UP_PROVIDER_FAILED:
    "Cổng thanh toán chưa tạo được liên kết nạp tiền. Vui lòng thử lại sau.",
  PAYMENT_PROVIDER_NOT_CONFIGURED:
    "Thanh toán trực tuyến hiện chưa khả dụng. Vui lòng thử lại sau.",
};

export function walletErrorMessage(error: unknown): string {
  const code = (error as ApiError | undefined)?.code ?? "";
  if (WALLET_ERRORS[code]) return WALLET_ERRORS[code];
  return getFriendlyErrorMessage(
    error,
    "Không thể thực hiện thao tác với ví lúc này. Vui lòng thử lại sau.",
  );
}
