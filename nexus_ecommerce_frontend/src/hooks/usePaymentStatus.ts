import { useCallback, useEffect, useRef, useState } from "react";
import { cancelPayosPayment, getPaymentStatus } from "../api/checkoutApi";
import { readOutcome, type PaymentOutcome } from "../commerce/paymentOutcome";
import type { PaymentStatus } from "../types/checkoutType";

/**
 * Cổng thanh toán chuyển trình duyệt về trước khi gửi webhook sang máy chủ,
 * nên lần đọc đầu tiên thường vẫn thấy đơn hàng đang chờ. Hỏi lại vài lần rồi
 * dừng, thay vì hỏi mãi.
 */
const RETRY_DELAY_MS = 2000;
const MAX_PENDING_RETRIES = 5;

interface PaymentStatusState {
  status: PaymentStatus | null;
  outcome: PaymentOutcome | null;
  loading: boolean;
  /** Đang chờ máy chủ xác nhận, không phải lần tải đầu. */
  settling: boolean;
  error: string | null;
  reload: () => void;
}

export function usePaymentStatus(
  orderId: string | null,
  cancelRequested = false,
  cancelProviderReference?: string | null,
): PaymentStatusState {
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const [loading, setLoading] = useState(Boolean(orderId));
  const [settling, setSettling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const timerRef = useRef<number | null>(null);
  const cancelAttemptedRef = useRef<string | null>(null);
  const cancelFailureRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const reload = useCallback(() => {
    clearTimer();
    setAttempt(0);
    cancelAttemptedRef.current = null;
    cancelFailureRef.current = false;
    setError(null);
    setLoading(true);
  }, []);

  useEffect(() => {
    if (!orderId) {
      setLoading(false);
      return;
    }

    let active = true;

    const applyStatus = (result: PaymentStatus) => {
      if (!active) return;
      setStatus(result);
      setError(null);

      if (readOutcome(result) === "PENDING" && attempt < MAX_PENDING_RETRIES) {
        setSettling(true);
        timerRef.current = window.setTimeout(() => {
          if (active) setAttempt((value) => value + 1);
        }, RETRY_DELAY_MS);
        return;
      }
      setSettling(false);
    };

    const loadStatus = () =>
      getPaymentStatus(orderId)
        .then((result) => {
          const providerReference =
            cancelProviderReference || result.providerReference;
          if (
            cancelRequested &&
            !cancelFailureRef.current &&
            result.status.toUpperCase() === "PENDING" &&
            providerReference &&
            cancelAttemptedRef.current !== providerReference
          ) {
            cancelAttemptedRef.current = providerReference;
            setSettling(true);
            return cancelPayosPayment(providerReference).then(() =>
              getPaymentStatus(orderId),
            );
          }
          return result;
        })
        .then((result) => {
          if (result) applyStatus(result);
        })
        .catch(() => {
          if (!active) return;
          cancelFailureRef.current = true;
          setSettling(false);
          setError(
            "Không đọc được trạng thái thanh toán. Đơn hàng của bạn vẫn được giữ nguyên.",
          );
        })
        .finally(() => {
          if (active) setLoading(false);
        });

    loadStatus();

    return () => {
      active = false;
      clearTimer();
    };
  }, [orderId, attempt, cancelRequested, cancelProviderReference]);

  useEffect(() => clearTimer, []);

  return {
    status,
    outcome: status ? readOutcome(status) : null,
    loading,
    settling,
    error,
    reload,
  };
}
