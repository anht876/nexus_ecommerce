import { useCallback, useEffect, useRef, useState } from "react";
import {
  AUCTION_DEPOSIT_MODE,
  createTopUpIntent,
  getMyAuctionDeposit,
  getWalletBalance,
  placeAuctionDeposit,
} from "../api/auctionDepositApi";
import { depositErrorMessage } from "../utils/depositErrors";
import {
  clearPaymentReturnParams,
  readPaymentReturn,
} from "../commerce/paymentReturn";
import { clearPendingTopUp, rememberTopUp } from "../store/pendingTopUpStore";
import type { AuctionDepositInfo } from "../types/auctionDepositType";

/** Chờ webhook của cổng thanh toán cộng tiền vào ví. */
const TOP_UP_POLL_INTERVAL_MS = 2000;
const TOP_UP_POLL_ATTEMPTS = 5;

const messageOf = (error: unknown, fallback: string) => {
  const message = depositErrorMessage(error);
  return message || fallback;
};

/**
 * Trạng thái đặt cọc của người mua cho một phiên đấu giá.
 * Số dư và trạng thái cọc chỉ đổi theo kết quả BE trả về, FE không tự cộng trừ.
 */
export function useAuctionDeposit(
  auctionId: string | undefined,
  startingPrice: number,
  isLoggedIn: boolean,
) {
  const mode = AUCTION_DEPOSIT_MODE;
  const enabled = mode !== "off";
  const [deposit, setDeposit] = useState<AuctionDepositInfo | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const handledReturn = useRef(false);

  const load = useCallback(async () => {
    if (!enabled || !auctionId || !isLoggedIn) return;
    setLoading(true);
    setError("");
    try {
      const [wallet, info] = await Promise.all([
        getWalletBalance(),
        getMyAuctionDeposit(auctionId, startingPrice),
      ]);
      setBalance(wallet.availableAmount);
      setDeposit(info);
    } catch (loadError) {
      setError(messageOf(loadError, "Không thể tải thông tin đặt cọc."));
    } finally {
      setLoading(false);
    }
  }, [enabled, auctionId, startingPrice, isLoggedIn]);

  useEffect(() => {
    void load();
  }, [load]);

  // `load` đổi theo `startingPrice`, mà giá khởi điểm thường tải xong sau lần
  // render đầu. Giữ bản mới nhất trong ref để effect bên dưới chỉ chạy một lần,
  // nếu không thì lần dọn dẹp của effect cũ sẽ huỷ luôn chuỗi đọc lại số dư.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  /**
   * Nạp ví cho tiền cọc quay về thẳng trang phiên đấu giá chứ không qua trang
   * kết quả thanh toán, nên kết quả phải được đọc ở đây.
   *
   * Khi nạp thành công, cổng thanh toán trả trình duyệt về trước lúc webhook kịp
   * cộng tiền, nên lần đọc số dư đầu tiên vẫn thấy số cũ. Đọc lại vài lần thay vì
   * để người dùng nhìn thấy số dư 0 đ ngay sau khi vừa trả tiền xong.
   */
  useEffect(() => {
    if (handledReturn.current) return;
    const result = readPaymentReturn();
    if (!result.cancelled && !result.status) return;
    handledReturn.current = true;
    clearPaymentReturnParams();

    if (result.cancelled) {
      clearPendingTopUp();
      setNotice("Đã huỷ nạp tiền đặt cọc. Số dư ví không thay đổi.");
      return;
    }
    if (result.status !== "PAID") return;

    clearPendingTopUp();
    setNotice("Đã nhận thanh toán, đang cập nhật số dư ví…");
    let attempt = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const poll = () => {
      attempt += 1;
      void loadRef.current();
      if (attempt < TOP_UP_POLL_ATTEMPTS)
        timers.push(setTimeout(poll, TOP_UP_POLL_INTERVAL_MS));
      else setNotice("");
    };
    timers.push(setTimeout(poll, TOP_UP_POLL_INTERVAL_MS));
    return () => timers.forEach(clearTimeout);
  }, []);

  /** Chặn bấm lặp: mọi thao tác ghi đi qua đây, chỉ một thao tác chạy tại một thời điểm. */
  const guarded = async (action: () => Promise<void>, fallback: string) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      return true;
    } catch (actionError) {
      setError(messageOf(actionError, fallback));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const topUp = (amount: number) =>
    guarded(async () => {
      const intent = await createTopUpIntent(amount);
      if (intent.paymentUrl) {
        // Cổng thanh toán trả về `?view=payment-result&orderId=<mã nạp tiền>`.
        // Mã đó không có trong `commerce.orders`, nên nếu không đánh dấu ở đây
        // thì trang kết quả coi nó là mã đơn hàng, gọi
        // `GET /orders/:id/payment-status`, nhận 404 ORDER_NOT_FOUND và báo
        // "Chưa đọc được trạng thái". Ví trong trang hồ sơ đã đánh dấu, luồng
        // đặt cọc thì chưa.
        rememberTopUp({
          topUpIntentId: intent.topUpId,
          amount: intent.amount,
          balanceBefore: balance ?? 0,
        });
        // Live: số dư chỉ tăng sau khi cổng thanh toán xác nhận; quay lại trang sẽ tải lại.
        window.location.assign(intent.paymentUrl);
        return;
      }
      const wallet = await getWalletBalance();
      setBalance(wallet.availableAmount);
    }, "Không thể tạo giao dịch nạp tiền.");

  const placeDeposit = () =>
    guarded(async () => {
      if (!auctionId) return;
      const info = await placeAuctionDeposit(auctionId);
      setDeposit(info);
      const wallet = await getWalletBalance();
      setBalance(wallet.availableAmount);
    }, "Không thể đặt cọc. Vui lòng thử lại.");

  return {
    mode,
    enabled,
    deposit,
    balance,
    loading,
    busy,
    error,
    /** Thông báo không phải lỗi, ví dụ người dùng vừa huỷ nạp tiền. */
    notice,
    dismissNotice: () => setNotice(""),
    /** Có cọc đang giữ cho phiên này. */
    held: deposit?.status === "HELD",
    /**
     * Chặn trả giá khi bật luồng cọc mà chưa đặt cọc.
     * Nếu không đọc được thông tin cọc (backend cũ chưa có API) thì không chặn,
     * để lỗi của luồng cọc không làm hỏng luôn việc trả giá.
     */
    blocksBidding: enabled && Boolean(deposit) && deposit?.status !== "HELD",
    reload: load,
    topUp,
    placeDeposit,
  };
}

export type AuctionDepositState = ReturnType<typeof useAuctionDeposit>;
