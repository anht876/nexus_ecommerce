import { useCallback, useEffect, useRef, useState } from "react";
import { createTopUpIntent, getWalletBalance } from "../api/walletApi";
import { walletErrorMessage } from "../utils/walletErrors";
import { rememberTopUp } from "../store/pendingTopUpStore";
import type { WalletBalance } from "../types/walletType";

export interface WalletState {
  balance: WalletBalance | null;
  loading: boolean;
  /** Đang tạo yêu cầu nạp tiền; dùng để chặn bấm lặp. */
  busy: boolean;
  error: string;
  reload: () => void;
  topUp: (amount: number) => Promise<boolean>;
}

/**
 * Số dư ví và nạp tiền.
 * FE không tự cộng trừ số dư: nạp tiền chỉ chuyển người dùng sang cổng thanh
 * toán, số dư đổi sau khi BE nhận webhook thành công.
 */
export function useWallet(enabled = true): WalletState {
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getWalletBalance(controller.signal)
      .then((next) => setBalance(next))
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        setError(walletErrorMessage(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [enabled, reloadToken]);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  // Giữ bản mới nhất để topUp không phải tạo lại mỗi lần số dư đổi.
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const topUp = useCallback(async (amount: number): Promise<boolean> => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const intent = await createTopUpIntent(amount);
      if (!intent.paymentUrl) {
        setError(
          "Cổng thanh toán chưa trả về liên kết nạp tiền. Vui lòng thử lại.",
        );
        return false;
      }
      // Nhớ lại để khi cổng thanh toán trả về, trang kết quả biết đây là nạp ví
      // chứ không phải đơn hàng.
      rememberTopUp({
        topUpIntentId: intent.topUpIntentId,
        amount: Number(intent.amount),
        balanceBefore: Number(balanceRef.current?.availableBalance ?? 0),
      });
      window.location.assign(intent.paymentUrl);
      return true;
    } catch (topUpError) {
      setError(walletErrorMessage(topUpError));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  return { balance, loading, busy, error, reload, topUp };
}
