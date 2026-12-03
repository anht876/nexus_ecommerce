import type { PaymentStatus } from "../types/checkoutType";

export type PaymentOutcome = "PAID" | "FAILED" | "PENDING";

/** Trạng thái đơn hàng coi như đã thanh toán xong. */
const PAID_ORDER_STATUSES = new Set(["PAID", "CONFIRMED", "COMPLETED"]);
const PAID_PAYMENT_STATUSES = new Set(["PAID", "SUCCEEDED"]);
const FAILED_PAYMENT_STATUSES = new Set([
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
]);

/**
 * Quy trạng thái của máy chủ về ba kết quả để hiển thị.
 *
 * Cổng thanh toán chuyển trình duyệt về trước khi gửi webhook, nên ngay sau
 * khi thanh toán đơn hàng có thể vẫn đang ở trạng thái chờ. "PENDING" nghĩa là
 * chưa có kết luận chứ không phải thất bại.
 */
export function readOutcome(status: PaymentStatus): PaymentOutcome {
  const orderStatus = (status.orderStatus || "").toUpperCase();
  const paymentStatus = (status.paymentStatus || "").toUpperCase();
  const latest = (status.status || "").toUpperCase();

  if (
    PAID_ORDER_STATUSES.has(orderStatus) ||
    PAID_PAYMENT_STATUSES.has(paymentStatus) ||
    PAID_PAYMENT_STATUSES.has(latest)
  ) {
    return "PAID";
  }

  if (
    FAILED_PAYMENT_STATUSES.has(paymentStatus) ||
    FAILED_PAYMENT_STATUSES.has(latest)
  ) {
    return "FAILED";
  }

  return "PENDING";
}

/** Số tiền từ máy chủ là chuỗi; trả về `null` khi không đọc được. */
export function readAmount(status: PaymentStatus): number | null {
  const value = Number(status.amount);
  return Number.isFinite(value) ? value : null;
}
