/**
 * Ghi nhớ yêu cầu nạp ví vừa gửi đi, trước khi chuyển sang cổng thanh toán.
 *
 * Cổng thanh toán trả người dùng về `?view=payment-result&orderId=<id>`, nhưng với
 * nạp ví thì `<id>` là mã giao dịch nạp tiền chứ không phải mã đơn hàng — tra cứu
 * đơn hàng sẽ không thấy. Lưu lại ở đây để trang kết quả biết đó là nạp ví.
 *
 * Dùng sessionStorage và bọc try/catch vì trình duyệt có thể chặn storage.
 */
const STORAGE_KEY = "nexus.pendingTopUp";

export interface PendingTopUp {
  topUpIntentId: string;
  amount: number;
  /** Số dư khả dụng ngay trước khi chuyển sang cổng thanh toán. */
  balanceBefore: number;
}

export function rememberTopUp(pending: PendingTopUp): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // Không lưu được thì trang kết quả chỉ mất phần nhận diện nạp ví.
  }
}

export function readPendingTopUp(): PendingTopUp | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingTopUp;
    return typeof parsed?.topUpIntentId === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearPendingTopUp(topUpIntentId?: string): void {
  if (topUpIntentId) {
    const pending = readPendingTopUp();
    if (pending?.topUpIntentId !== topUpIntentId) return;
  }
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Không xoá được cũng không sao, lần nạp sau sẽ ghi đè.
  }
}
