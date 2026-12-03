import { useSyncExternalStore } from "react";

/**
 * Mã giảm giá người mua đã chọn (từ Kho ưu đãi hoặc giỏ hàng), mang sang bước thanh toán.
 * Lưu trong sessionStorage để không mất khi tải lại trang; mọi truy cập đều bọc try/catch
 * vì trình duyệt có thể chặn storage (chế độ ẩn danh, chặn dữ liệu trang web).
 */
const STORAGE_KEY = "nexus.selectedVoucherCode";
const listeners = new Set<() => void>();

function readStored(): string {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

let selectedCode = readStored();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSelectedVoucherCode(): string {
  return selectedCode;
}

export function selectVoucherCode(code: string): void {
  selectedCode = code.trim().toUpperCase();
  try {
    if (selectedCode) window.sessionStorage.setItem(STORAGE_KEY, selectedCode);
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Không lưu được thì vẫn giữ trong bộ nhớ cho phiên hiện tại.
  }
  emit();
}

export function clearSelectedVoucher(): void {
  selectVoucherCode("");
}

export function useSelectedVoucherCode(): string {
  return useSyncExternalStore(subscribe, getSelectedVoucherCode);
}
