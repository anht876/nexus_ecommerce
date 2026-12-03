import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Wallet, XCircle } from "lucide-react";
import { Button } from "../ui/button";
import { formatVnd } from "../../lib/format";
import { getTopUpStatus, getWalletBalance } from "../../api/walletApi";
import {
  clearPendingTopUp,
  type PendingTopUp,
} from "../../store/pendingTopUpStore";

const POLL_INTERVAL_MS = 3000;
const MAX_ATTEMPTS = 20;

interface TopUpResultCardProps {
  pending: PendingTopUp;
  onGoToWallet: () => void;
  onGoToHome: () => void;
}

/**
 * Kết quả nạp ví sau khi quay về từ cổng thanh toán.
 *
 * Trạng thái được xác nhận qua Commerce; kết quả quay về từ cổng chỉ là gợi ý.
 * Khi webhook bị trễ, API sẽ đối soát trạng thái PayOS trước khi cập nhật ví.
 */
export function TopUpResultCard({
  pending,
  onGoToWallet,
  onGoToHome,
}: TopUpResultCardProps) {
  const [balance, setBalance] = useState<number | null>(null);
  const [status, setStatus] = useState<"PENDING" | "PAID" | "FAILED">(
    "PENDING",
  );
  const [attempts, setAttempts] = useState(0);
  const [retryToken, setRetryToken] = useState(0);
  const [checkFailed, setCheckFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const done = status === "PAID";
  const failed = status === "FAILED";
  const exhausted = !done && !failed && attempts >= MAX_ATTEMPTS;

  useEffect(() => {
    let cancelled = false;

    const check = async (attempt: number) => {
      try {
        const result = await getTopUpStatus(pending.topUpIntentId);
        if (cancelled) return;
        setCheckFailed(false);
        if (result.status === "PAID") {
          setStatus("PAID");
          clearPendingTopUp(pending.topUpIntentId);
          const wallet = await getWalletBalance();
          if (!cancelled) setBalance(Number(wallet.availableBalance));
          return;
        }
        if (result.status === "FAILED") {
          setStatus("FAILED");
          clearPendingTopUp(pending.topUpIntentId);
          return;
        }
        setStatus("PENDING");
      } catch {
        if (cancelled) return;
        setCheckFailed(true);
      }
      if (cancelled) return;
      setAttempts(attempt + 1);
      if (attempt + 1 < MAX_ATTEMPTS) {
        timer.current = setTimeout(
          () => void check(attempt + 1),
          POLL_INTERVAL_MS,
        );
      }
    };

    setAttempts(0);
    void check(0);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [pending.topUpIntentId, retryToken]);

  if (failed) {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-border bg-white p-8 text-center shadow-xs">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-rose-50 text-rose-600">
          <XCircle className="size-7" />
        </span>
        <h1 className="mt-4 text-xl font-extrabold text-heading">
          Giao dịch không thành công
        </h1>
        <p className="mt-2 text-sm text-text-secondary">
          Nexus xác nhận giao dịch không thành công. Nếu PayOS đã thu tiền, vui
          lòng liên hệ bộ phận hỗ trợ để được kiểm tra.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={onGoToWallet}>
            <Wallet /> Xem ví của tôi
          </Button>
          <Button type="button" variant="outline" onClick={onGoToHome}>
            Về trang chủ
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-border bg-white p-8 text-center shadow-xs">
      <span
        className={`mx-auto flex size-14 items-center justify-center rounded-full ${
          done
            ? "bg-success-surface text-success"
            : failed
              ? "bg-rose-50 text-rose-600"
              : "bg-info-surface text-primary"
        }`}
      >
        {done ? (
          <CheckCircle2 className="size-7" />
        ) : failed ? (
          <XCircle className="size-7" />
        ) : exhausted ? (
          <Wallet className="size-7" />
        ) : (
          <Loader2 className="size-7 animate-spin" />
        )}
      </span>

      <h1 className="mt-4 text-xl font-extrabold text-heading">
        {done
          ? "Nạp tiền thành công"
          : failed
            ? "Giao dịch không thành công"
            : exhausted
              ? "Chưa xác nhận được giao dịch"
              : "Đang xác nhận giao dịch..."}
      </h1>

      <p className="mt-2 text-sm text-text-secondary">
        {done
          ? `Đã cộng ${formatVnd(pending.amount)} vào ví của bạn.`
          : failed
            ? "Khoản nạp chưa được ghi có. Nếu PayOS đã nhận tiền, hãy thử kiểm tra lại hoặc liên hệ bộ phận hỗ trợ."
            : exhausted
              ? "Chưa xác nhận được trạng thái. Bạn có thể kiểm tra lại sau."
              : "Vui lòng đợi trong giây lát."}
      </p>

      {balance !== null && (
        <dl className="mt-5 rounded-xl border border-border bg-surface px-4 py-3 text-sm">
          <dt className="text-text-secondary">Số dư khả dụng</dt>
          <dd className="mt-0.5 text-2xl font-black text-primary">
            {formatVnd(balance)}
          </dd>
        </dl>
      )}

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {exhausted && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setAttempts(0);
              setRetryToken((value) => value + 1);
            }}
          >
            Kiểm tra lại
          </Button>
        )}
        {checkFailed && (
          <p className="basis-full text-center text-sm text-text-secondary">
            Chưa kết nối được để kiểm tra trạng thái. Hãy thử lại sau.
          </p>
        )}
        <Button type="button" onClick={onGoToWallet}>
          <Wallet /> Xem ví của tôi
        </Button>
        <Button type="button" variant="outline" onClick={onGoToHome}>
          Về trang chủ
        </Button>
      </div>
    </section>
  );
}
