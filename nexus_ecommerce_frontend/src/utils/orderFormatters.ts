import type { OrderStatus, PaymentStatus } from "../types/orderType";

export function formatVND(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))} ₫`;
}

export function formatDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function formatDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
  }).format(date);
}

export function isPaymentExpired(paymentDeadline: string | null): boolean {
  return paymentDeadline !== null && Date.parse(paymentDeadline) <= Date.now();
}

export function orderStatusLabel(
  status: OrderStatus,
  paymentMethod?: string,
): string {
  if (status === "PENDING_PAYMENT" && paymentMethod === "CASH_ON_DELIVERY") {
    return "Chờ xử lý";
  }
  return ORDER_STATUS_META[status].label;
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    label: string;
    bgClass: string;
    textClass: string;
    borderClass: string;
    tone: "warning" | "info" | "success" | "danger";
  }
> = {
  PENDING_PAYMENT: {
    label: "Chờ thanh toán",
    bgClass: "bg-warning-surface",
    textClass: "text-warning-text",
    borderClass: "border-warning-border",
    tone: "warning",
  },
  PAID: {
    label: "Đã thanh toán",
    bgClass: "bg-info-surface",
    textClass: "text-primary",
    borderClass: "border-info-border",
    tone: "info",
  },
  PROCESSING: {
    label: "Đang xử lý",
    bgClass: "bg-info-surface",
    textClass: "text-primary",
    borderClass: "border-info-border",
    tone: "info",
  },
  SHIPPING: {
    label: "Đang giao",
    bgClass: "bg-info-surface",
    textClass: "text-primary",
    borderClass: "border-info-border",
    tone: "info",
  },
  DELIVERED: {
    label: "Đã giao",
    bgClass: "bg-green-50",
    textClass: "text-success",
    borderClass: "border-green-200",
    tone: "success",
  },
  CANCELLED: {
    label: "Đã hủy",
    bgClass: "bg-red-50",
    textClass: "text-danger",
    borderClass: "border-red-200",
    tone: "danger",
  },
  REFUND_PENDING: {
    label: "Đang hoàn tiền",
    bgClass: "bg-warning-surface",
    textClass: "text-warning-text",
    borderClass: "border-warning-border",
    tone: "warning",
  },
  REFUNDED: {
    label: "Đã hoàn tiền",
    bgClass: "bg-green-50",
    textClass: "text-success",
    borderClass: "border-green-200",
    tone: "success",
  },
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  UNPAID: "Chưa thanh toán",
  PAID: "Đã thanh toán",
  REFUND_PENDING: "Đang hoàn tiền",
  REFUNDED: "Đã hoàn tiền",
  CANCELLED: "Đã hủy thanh toán",
};
