/**
 * Kết quả mà cổng thanh toán gắn vào URL khi chuyển trình duyệt quay về.
 *
 * PayOS luôn kèm `code`, `id`, `orderCode`, `cancel` và `status`; riêng đường dẫn
 * huỷ của đơn hàng thì BE thêm `cancelled=true`. Trước đây FE bỏ qua hết các
 * tham số này và chỉ gọi API tra cứu trạng thái, nên khi người dùng bấm huỷ ở
 * cổng thanh toán thì màn hình kết quả báo "Chưa đọc được trạng thái" thay vì
 * nói rõ là giao dịch đã bị huỷ.
 */
export interface PaymentReturn {
  cancelled: boolean;
  /** `PAID`, `CANCELLED`, `PENDING`... viết hoa; rỗng khi không có trong URL. */
  status: string;
  orderCode: string;
}

/** Các tham số do cổng thanh toán gắn thêm, cần xoá sau khi đã đọc xong. */
const RETURN_PARAMS = [
  "cancel",
  "cancelled",
  "status",
  "code",
  "id",
  "orderCode",
] as const;

export function readPaymentReturn(
  search: string = typeof window === "undefined" ? "" : window.location.search,
): PaymentReturn {
  const params = new URLSearchParams(search);
  const status = (params.get("status") ?? "").toUpperCase();
  return {
    cancelled:
      params.get("cancel") === "true" ||
      params.get("cancelled") === "true" ||
      status === "CANCELLED",
    status,
    orderCode: params.get("orderCode") ?? "",
  };
}

/**
 * Xoá tham số của cổng thanh toán khỏi thanh địa chỉ.
 *
 * `navigateTo` dựng URL mới từ URL hiện tại và chỉ xoá các tham số của riêng ứng
 * dụng, nên nếu không dọn thì `status=CANCELLED` còn bám theo người dùng qua mọi
 * lần chuyển trang cho tới khi tải lại trang.
 */
export function clearPaymentReturnParams(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of RETURN_PARAMS) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) window.history.replaceState(window.history.state, "", url);
  } catch {
    // Không sửa được URL thì cũng không ảnh hưởng tới nội dung đang hiển thị.
  }
}
