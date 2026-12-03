import type { ApiError } from "../types/apiType";
import { getFriendlyErrorMessage } from "./apiErrorHelpers";
export function formatSellerMoney(
  value: string | number,
  currencyCode: string,
): string {
  const formatter = new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: currencyCode,
  });
  if (typeof value === "number") return formatter.format(value);
  if (/^-?\d+$/.test(value)) {
    try {
      return formatter.format(BigInt(value));
    } catch {
      /* fall through for oversized runtimes */
    }
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? formatter.format(numeric) : "—";
}
export function formatSellerDate(value: string | null | undefined): string {
  if (!value) return "—";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(
        Number(dateOnly[1]),
        Number(dateOnly[2]) - 1,
        Number(dateOnly[3]),
      )
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}
export function getSellerError(error: unknown): ApiError | null {
  return error instanceof Error && "status" in error
    ? (error as ApiError)
    : null;
}
export function errorText(error: unknown): string {
  const api = getSellerError(error);
  if (api?.status === 401)
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  if (api?.status === 403) return "Tài khoản không có quyền xem dữ liệu này.";
  return getFriendlyErrorMessage(
    error,
    "Không thể tải dữ liệu. Vui lòng thử lại.",
  );
}
