const numberFormatter = new Intl.NumberFormat("vi-VN");
const vndFormatter = new Intl.NumberFormat("vi-VN");

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function normalizeNumericInput(value: string): string {
  const cleaned = value.replace(/[^\d.,]/g, "");
  if (!cleaned) return "";

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  const decimalIndex = Math.max(lastComma, lastDot);
  const decimalDigits =
    decimalIndex === -1 ? "" : cleaned.slice(decimalIndex + 1);
  const isDecimal = decimalIndex !== -1 && decimalDigits.length <= 2;

  if (!isDecimal) return cleaned.replace(/\D/g, "");

  const integerPart = cleaned.slice(0, decimalIndex).replace(/\D/g, "");
  const fractionPart = decimalDigits.replace(/\D/g, "").slice(0, 2);
  return `${integerPart || "0"}.${fractionPart}`;
}

export function formatNumericInput(value: number | string): string {
  const raw = String(value);
  if (!raw) return "";

  const normalized = normalizeNumericInput(raw);
  if (!normalized) return "";
  const [integerPart, fractionPart] = normalized.split(".");
  const formattedInteger = numberFormatter.format(Number(integerPart || 0));

  return fractionPart === undefined
    ? formattedInteger
    : `${formattedInteger},${fractionPart}`;
}

/** 1290000 -> "1.290.000 đ" */
export function formatVnd(amount: number): string {
  return `${vndFormatter.format(Math.round(amount))} đ`;
}

/** Date-only or ISO string -> "18/10/2026" in the user's local time */
export function formatDate(iso: string): string {
  const date = parseDateValue(iso);
  if (!date) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

/** Keep API date values safe for <input type="date"> without UTC date shifts. */
export function toDateInputValue(value?: string | null): string {
  if (!value) return "";
  const dateOnly = value.match(/^(\d{4}-\d{2}-\d{2})(?:T|$)/);
  if (dateOnly) return dateOnly[1];
  const usDate = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usDate) {
    return `${usDate[3]}-${usDate[1].padStart(2, "0")}-${usDate[2].padStart(2, "0")}`;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function formatDateOnly(value?: string | null): string {
  const dateValue = toDateInputValue(value);
  if (!dateValue) return "";
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

function parseDateValue(value: string): Date | null {
  const dateValue = toDateInputValue(value);
  if (!dateValue) return null;
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** ISO string -> "18/10/2026, 14:30" (giờ địa phương của người dùng) */
export function formatDateTime(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
