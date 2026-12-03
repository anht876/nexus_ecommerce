import React, { useMemo, useState } from "react";
import { createPaymentIntent } from "../api/checkoutApi";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { HomeHeader } from "../components/HomeHeader";
import { HomeFooter } from "../components/HomeFooter";
import { Button } from "../components/ui/button";
import { PaymentResultCard } from "../components/checkout/PaymentResultCard";
import { usePaymentStatus } from "../hooks/usePaymentStatus";
import { TopUpResultCard } from "../components/checkout/TopUpResultCard";
import { readPendingTopUp } from "../store/pendingTopUpStore";
import type { StoredUser } from "../types/authType";
import type { ProfileTab } from "../types/appType";

interface PaymentResultViewProps {
  /** Lấy từ tham số `orderId` mà máy chủ gắn vào URL khi chuyển hướng về. */
  orderId: string | null;
  isLoggedIn: boolean;
  user: StoredUser | null;
  onGoToHome: () => void;
  onGoToCart: () => void;
  onGoToPromotions: () => void;
  onOpenProducts: () => void;
  onOpenAuctions: () => void;
  onOpenOrders: () => void;
  onGoToLogin: () => void;
  onGoToRegister: () => void;
  onGoToProfile: (tab?: ProfileTab) => void;
  onGoToAdmin?: () => void;
  onLogout: () => void;
}

export const PaymentResultView: React.FC<PaymentResultViewProps> = ({
  orderId,
  isLoggedIn,
  user,
  onGoToHome,
  onGoToCart,
  onGoToPromotions,
  onOpenProducts,
  onOpenAuctions,
  onOpenOrders,
  onGoToLogin,
  onGoToRegister,
  onGoToProfile,
  onGoToAdmin,
  onLogout,
}) => {
  // Nạp ví quay về cùng một URL nhưng `orderId` lại là mã giao dịch nạp tiền,
  // nên tra cứu đơn hàng sẽ không thấy. Nhận diện bằng mã đã lưu lúc bấm nạp.
  const pendingTopUp = useMemo(() => {
    const pending = readPendingTopUp();
    return pending && pending.topUpIntentId === orderId ? pending : null;
  }, [orderId]);

  const paymentParams = useMemo(
    () => new URLSearchParams(window.location.search),
    [],
  );
  const cancelRequested =
    paymentParams.get("cancelled") === "true" ||
    paymentParams.get("cancel") === "true" ||
    paymentParams.get("status") === "CANCELLED";
  const cancelProviderReference =
    paymentParams.get("orderCode") || paymentParams.get("ordercode");

  const { status, outcome, loading, settling, error, reload } =
    usePaymentStatus(
      pendingTopUp ? null : orderId,
      cancelRequested,
      cancelProviderReference,
    );
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const retryPayment = () => {
    if (!orderId || retrying) return;
    setRetrying(true);
    setRetryError(null);
    createPaymentIntent(orderId, "PAYOS")
      .then((payment) => {
        const paymentUrl = payment.maskedMetadata?.paymentUrl;
        if (!paymentUrl) {
          throw new Error("Không thể mở cổng thanh toán. Vui lòng thử lại.");
        }
        window.location.assign(paymentUrl);
      })
      .catch((retryFailure: unknown) => {
        setRetryError(
          retryFailure instanceof Error
            ? retryFailure.message
            : "Không thể tạo lại thanh toán. Vui lòng thử lại.",
        );
      })
      .finally(() => setRetrying(false));
  };

  return (
    <div className="min-h-screen bg-page pb-16 font-sans">
      <HomeHeader
        isLoggedIn={isLoggedIn}
        user={user}
        onGoToHome={onGoToHome}
        onGoToPromotions={onGoToPromotions}
        onGoToCart={onGoToCart}
        onOpenProducts={onOpenProducts}
        onOpenAuctions={onOpenAuctions}
        onOpenOrders={onOpenOrders}
        onGoToLogin={onGoToLogin}
        onGoToRegister={onGoToRegister}
        onGoToProfile={onGoToProfile}
        onGoToAdmin={onGoToAdmin}
        onLogout={onLogout}
      />

      <main className="mx-auto max-w-2xl px-4 pt-10 md:px-8">
        {pendingTopUp && (
          <TopUpResultCard
            pending={pendingTopUp}
            onGoToWallet={() => onGoToProfile("wallet")}
            onGoToHome={onGoToHome}
          />
        )}

        {!pendingTopUp && !orderId && (
          <section
            className="rounded-3xl border border-border bg-white p-10 text-center"
            role="alert"
          >
            <AlertTriangle
              className="mx-auto size-8 text-warning"
              aria-hidden="true"
            />
            <h1 className="mt-3 text-xl font-black text-heading">
              Không xác định được đơn hàng
            </h1>
            <p className="mt-2 text-sm text-text-secondary">
              Đường dẫn thiếu mã đơn hàng. Nếu bạn vừa thanh toán, hãy kiểm tra
              lại trong mục đơn hàng của bạn trước khi thanh toán lần nữa.
            </p>
            <Button type="button" className="mt-5" onClick={onGoToHome}>
              Về trang chủ
            </Button>
          </section>
        )}

        {!pendingTopUp && orderId && loading && (
          <div
            className="flex flex-col items-center gap-2 rounded-3xl border border-border bg-white p-16 text-muted"
            role="status"
          >
            <Loader2 className="size-6 animate-spin text-primary" />
            <p className="text-sm">Đang kiểm tra kết quả thanh toán…</p>
          </div>
        )}

        {!pendingTopUp && orderId && !loading && error && (
          <section
            className="rounded-3xl border border-border bg-white p-10 text-center"
            role="alert"
          >
            <AlertTriangle
              className="mx-auto size-8 text-warning"
              aria-hidden="true"
            />
            <h1 className="mt-3 text-xl font-black text-heading">
              Chưa đọc được trạng thái
            </h1>
            <p className="mt-2 text-sm text-text-secondary">{error}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Button type="button" variant="outline" onClick={reload}>
                <RefreshCw className="size-4" />
                Thử lại
              </Button>
              <Button type="button" onClick={onGoToHome}>
                Về trang chủ
              </Button>
            </div>
          </section>
        )}

        {!pendingTopUp &&
          orderId &&
          !loading &&
          !error &&
          status &&
          outcome && (
            <>
              <PaymentResultCard
                outcome={outcome}
                status={status}
                settling={settling}
              />

              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {retryError && (
                  <p className="basis-full text-center text-sm text-destructive">
                    {retryError}
                  </p>
                )}
                {outcome === "FAILED" && (
                  <Button
                    type="button"
                    onClick={retryPayment}
                    disabled={retrying}
                  >
                    {retrying ? "Đang mở thanh toán…" : "Thử thanh toán lại"}
                  </Button>
                )}
                {outcome === "PENDING" && (
                  <Button type="button" variant="outline" onClick={reload}>
                    <RefreshCw className="size-4" />
                    Kiểm tra lại
                  </Button>
                )}
                <Button
                  type="button"
                  variant={outcome === "PAID" ? "default" : "outline"}
                  onClick={onGoToHome}
                >
                  Tiếp tục mua sắm
                </Button>
                <Button type="button" variant="outline" onClick={onGoToCart}>
                  Về giỏ hàng
                </Button>
              </div>
            </>
          )}
      </main>

      <HomeFooter />
    </div>
  );
};
