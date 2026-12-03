import type { ApiError } from "../types/apiType";
import { getFriendlyErrorMessage } from "./apiErrorHelpers";

const NOT_APPLICABLE_REASONS: Record<string, string> = {
  inactive: "Mã giảm giá đang tạm ngưng.",
  not_started: "Mã giảm giá chưa đến thời gian áp dụng.",
  expired: "Mã giảm giá đã hết hạn.",
  minimum_order_not_met: "Đơn hàng chưa đạt giá trị tối thiểu của mã.",
  usage_limit_reached: "Mã giảm giá đã hết lượt sử dụng.",
  user_usage_limit_reached: "Bạn đã dùng hết số lần cho phép của mã này.",
};

const CHECKOUT_ERRORS: Record<string, string> = {
  PROMOTION_NOT_FOUND:
    "Mã giảm giá không tồn tại hoặc không áp dụng cho sản phẩm trong giỏ.",
  CART_EMPTY: "Giỏ hàng đang trống.",
  ACTIVE_CART_NOT_FOUND: "Không tìm thấy giỏ hàng. Vui lòng tải lại trang.",
  CHECKOUT_SESSION_EXPIRED: "Phiên thanh toán đã hết hạn. Vui lòng thử lại.",
  CHECKOUT_SELECTION_EMPTY:
    "Chưa có sản phẩm nào được chọn. Quay lại giỏ hàng để chọn sản phẩm.",
  CHECKOUT_SELECTION_INVALID:
    "Danh sách sản phẩm đã chọn không hợp lệ. Vui lòng tải lại giỏ hàng.",
  PAYMENT_PROVIDER_NOT_CONFIGURED:
    "Thanh toán trực tuyến hiện chưa khả dụng. Vui lòng thử lại sau.",
};

/** Đổi lỗi báo giá/mã giảm giá từ BE sang thông báo tiếng Việt. */
export function promotionErrorMessage(error: unknown): string {
  const apiError = error as ApiError | undefined;
  if (apiError?.code === "PROMOTION_NOT_APPLICABLE") {
    const reason = apiError.details?.reason;
    return (
      (typeof reason === "string" && NOT_APPLICABLE_REASONS[reason]) ||
      "Không thể áp dụng mã giảm giá này."
    );
  }
  if (apiError?.code && CHECKOUT_ERRORS[apiError.code]) {
    return CHECKOUT_ERRORS[apiError.code];
  }
  return getFriendlyErrorMessage(
    error,
    "Không thể áp dụng mã giảm giá. Vui lòng thử lại.",
  );
}

export function isPromotionError(error: unknown): boolean {
  const code = (error as ApiError | undefined)?.code ?? "";
  return code.startsWith("PROMOTION_");
}
