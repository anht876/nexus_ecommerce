import React, { useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../components/ToastProvider";
import { HomeHeader } from "../components/HomeHeader";
import { HomeFooter } from "../components/HomeFooter";
import { VoucherCard } from "../components/VoucherCard";
import { Button } from "../components/ui/button";
import { useVouchers } from "../hooks/useVouchers";
import { selectVoucherCode } from "../store/voucherSelectionStore";
import { copyText } from "../utils/clipboard";
import { getVoucherStatus } from "../commerce/voucherUtils";
import type { StoredUser } from "../types/authType";
import type { ProfileTab } from "../types/appType";
import type { VoucherStatus } from "../types/commerceType";

interface PromotionsViewProps {
  isLoggedIn: boolean;
  user: StoredUser | null;
  onGoToHome: () => void;
  onGoToCart: () => void;
  onOpenProducts: () => void;
  onOpenAuctions: () => void;
  onOpenOrders: () => void;
  onGoToLogin: () => void;
  onGoToRegister: () => void;
  onGoToProfile: (tab?: ProfileTab) => void;
  onGoToSellerProducts?: () => void;
  onGoToAdmin?: () => void;
  onLogout: () => void;
}

type Filter = "ALL" | "DISCOUNT" | "FREESHIP";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "ALL", label: "Tất cả" },
  { id: "DISCOUNT", label: "Giảm giá" },
  { id: "FREESHIP", label: "Miễn phí vận chuyển" },
];

// Mã còn dùng được hiển thị trước, mã đã hết hạn xuống cuối.
const STATUS_ORDER: Record<VoucherStatus, number> = {
  EXPIRING: 0,
  ACTIVE: 1,
  UPCOMING: 2,
  EXPIRED: 3,
};
const COPIED_FEEDBACK_MS = 2000;

export const PromotionsView: React.FC<PromotionsViewProps> = ({
  isLoggedIn,
  user,
  onGoToHome,
  onGoToCart,
  onOpenProducts,
  onOpenAuctions,
  onOpenOrders,
  onGoToLogin,
  onGoToRegister,
  onGoToProfile,
  onGoToSellerProducts,
  onGoToAdmin,
  onLogout,
}) => {
  const { error: showError, success: showSuccess } = useToast();
  const { vouchers, loading, errorMessage, reload } = useVouchers(showError);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const handleUse = (code: string) => {
    selectVoucherCode(code);
    showSuccess(`Đã chọn mã ${code}. Mã sẽ được áp dụng trong giỏ hàng.`);
    onGoToCart();
  };

  const handleCopy = async (code: string) => {
    const ok = await copyText(code);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    setCopyFailed(!ok);
    setCopiedCode(ok ? code : null);
    copiedTimer.current = setTimeout(() => {
      setCopiedCode(null);
      setCopyFailed(false);
    }, COPIED_FEEDBACK_MS);
  };

  const visibleVouchers = useMemo(() => {
    const now = new Date();
    return vouchers
      .filter((voucher) => {
        if (filter === "FREESHIP") return voucher.kind === "FREESHIP";
        if (filter === "DISCOUNT") return voucher.kind !== "FREESHIP";
        return true;
      })
      .sort((a, b) => {
        const byStatus =
          STATUS_ORDER[getVoucherStatus(a, now)] -
          STATUS_ORDER[getVoucherStatus(b, now)];
        return (
          byStatus ||
          new Date(a.endsAt).getTime() - new Date(b.endsAt).getTime()
        );
      });
  }, [vouchers, filter]);

  return (
    <div className="min-h-screen bg-page pb-16 font-sans">
      <HomeHeader
        isLoggedIn={isLoggedIn}
        user={user}
        initialTab="promotions"
        onGoToHome={onGoToHome}
        onGoToCart={onGoToCart}
        onOpenProducts={onOpenProducts}
        onOpenAuctions={onOpenAuctions}
        onOpenOrders={onOpenOrders}
        onGoToLogin={onGoToLogin}
        onGoToRegister={onGoToRegister}
        onGoToProfile={onGoToProfile}
        onGoToSellerProducts={onGoToSellerProducts}
        onGoToAdmin={onGoToAdmin}
        onLogout={onLogout}
      />

      <main className="max-w-[1400px] mx-auto px-4 md:px-8 pt-8 space-y-6">
        <div>
          <span className="text-[10px] font-bold text-muted uppercase">
            Kho ưu đãi
          </span>
          <h1 className="text-2xl font-extrabold text-heading">
            Kho ưu đãi &amp; Mã giảm giá
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            Chọn "Dùng ngay" để áp mã vào giỏ hàng, hoặc sao chép mã để nhập khi
            thanh toán.
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Lọc ưu đãi"
        >
          {FILTERS.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={filter === item.id ? "default" : "outline"}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        {/* Thông báo sao chép cho trình đọc màn hình và người dùng */}
        <p
          className="min-h-5 text-xs font-semibold"
          role="status"
          aria-live="polite"
        >
          {copiedCode && (
            <span className="text-success">Đã sao chép mã {copiedCode}</span>
          )}
          {copyFailed && (
            <span className="text-danger">
              Không thể sao chép tự động. Vui lòng bôi đen và sao chép mã thủ
              công.
            </span>
          )}
        </p>

        {loading && (
          <div
            className="grid grid-cols-2 gap-2 sm:gap-5 lg:grid-cols-3"
            aria-busy="true"
            aria-label="Đang tải ưu đãi"
          >
            {[0, 1, 2].map((key) => (
              <div
                key={key}
                className="h-56 rounded-2xl border border-border bg-surface animate-pulse"
              />
            ))}
          </div>
        )}

        {!loading && errorMessage && (
          <div
            className="rounded-2xl border border-border bg-white p-8 text-center space-y-3"
            role="alert"
          >
            <p className="text-sm text-text-secondary">{errorMessage}</p>
            <Button type="button" variant="outline" onClick={reload}>
              Thử lại
            </Button>
          </div>
        )}

        {!loading && !errorMessage && visibleVouchers.length === 0 && (
          <div className="rounded-2xl border border-border bg-white p-8 text-center text-sm text-text-secondary">
            Hiện chưa có ưu đãi nào trong mục này. Bạn hãy quay lại sau nhé.
          </div>
        )}

        {!loading && !errorMessage && visibleVouchers.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:gap-5 lg:grid-cols-3">
            {visibleVouchers.map((voucher) => (
              <VoucherCard
                key={voucher.id}
                voucher={voucher}
                copied={copiedCode === voucher.code}
                onCopy={handleCopy}
                onUse={handleUse}
              />
            ))}
          </div>
        )}
      </main>

      <HomeFooter />
    </div>
  );
};
