import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { HomeHeader } from "../components/HomeHeader";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CartSelectAllBar } from "../components/cart/CartSelectAllBar";
import { CartGroupCard } from "../components/cart/CartGroupCard";
import { CartSidebar } from "../components/cart/CartSidebar";
import {
  CartEmptyState,
  CartErrorState,
  CartLoadingSkeleton,
} from "../components/cart/CartStatusBlocks";
import { CartItemDetailModal } from "../components/cart/CartItemDetailModal";
import { groupLines, isPurchasable, summarize } from "../commerce/cartMath";
import {
  ensureCartLoaded,
  reloadCart,
  removeLine,
  setQuantity,
  setSelected,
  useCartState,
} from "../store/cartStore";
import type { CartLine } from "../types/commerceType";
import type { StoredUser } from "../types/authType";
import type { ProfileTab } from "../types/appType";

interface CartViewProps {
  isLoggedIn: boolean;
  user: StoredUser | null;
  onGoToHome: () => void;
  onGoToPromotions: () => void;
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
  onProceedToCheckout: () => void;
}

export const CartView: React.FC<CartViewProps> = ({
  isLoggedIn,
  user,
  onGoToHome,
  onGoToPromotions,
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
  onProceedToCheckout,
}) => {
  const { status, cart, error, selected, pending, notices } = useCartState();
  const [removeTarget, setRemoveTarget] = useState<CartLine | null>(null);
  const [detailLineId, setDetailLineId] = useState<string | null>(null);
  // Thông báo cục bộ khi người dùng gõ số lượng vượt tồn kho (không phải lỗi từ máy chủ).
  const [clampNotices, setClampNotices] = useState<Record<string, string>>({});
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    ensureCartLoaded();
  }, []);

  const lines = useMemo(() => cart?.lines ?? [], [cart]);
  const totalQuantity = useMemo(
    () => lines.reduce((total, line) => total + line.quantity, 0),
    [lines],
  );
  const groups = useMemo(() => groupLines(lines), [lines]);
  const totals = useMemo(() => summarize(lines, selected), [lines, selected]);
  const purchasableIds = useMemo(
    () => lines.filter(isPurchasable).map((line) => line.id),
    [lines],
  );
  const selectedPurchasable = purchasableIds.filter((id) =>
    selected.has(id),
  ).length;
  const mergedNotices = useMemo(
    () => ({ ...clampNotices, ...notices }),
    [clampNotices, notices],
  );

  const clearClampNotice = (lineId: string) =>
    setClampNotices((current) => {
      if (!(lineId in current)) return current;
      const { [lineId]: _removed, ...rest } = current;
      return rest;
    });

  const handleQuantityChange = (lineId: string, quantity: number) => {
    clearClampNotice(lineId);
    void setQuantity(lineId, quantity);
  };

  const handleClamped = (lineId: string, max: number) =>
    setClampNotices((current) => ({
      ...current,
      [lineId]: `Chỉ còn ${max} sản phẩm trong kho.`,
    }));

  const handleCancelRemove = useCallback(() => setRemoveTarget(null), []);

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    const ok = await removeLine(removeTarget.id);
    if (ok) {
      clearClampNotice(removeTarget.id);
      setRemoveTarget(null);
      // Dòng bị xóa kéo theo nút đã bấm: đưa tiêu điểm về tiêu đề trang để không mất vị trí.
      titleRef.current?.focus();
    }
  };

  const removing = removeTarget ? pending.has(removeTarget.id) : false;
  const detailLine = detailLineId
    ? (lines.find((line) => line.id === detailLineId) ?? null)
    : null;
  const loading = status === "idle" || (status === "loading" && !cart);

  return (
    <div className="min-h-screen bg-page pb-16 font-sans">
      <HomeHeader
        isLoggedIn={isLoggedIn}
        user={user}
        initialTab="cart"
        onGoToHome={onGoToHome}
        onGoToPromotions={onGoToPromotions}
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
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="text-2xl font-extrabold text-heading outline-none"
          >
            Giỏ hàng
            {lines.length > 0
              ? ` (${lines.length} mặt hàng · ${totalQuantity} sản phẩm)`
              : ""}
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Sản phẩm được tách theo từng gian hàng để tính phí vận chuyển và áp
            dụng mã giảm giá riêng.
          </p>
        </div>

        {loading && <CartLoadingSkeleton />}

        {status === "error" && !cart && (
          <CartErrorState message={error} onRetry={() => void reloadCart()} />
        )}

        {!loading && cart && lines.length === 0 && (
          <CartEmptyState onGoToHome={onGoToHome} />
        )}

        {!loading && cart && lines.length > 0 && (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-4">
              <CartSelectAllBar
                totalCount={purchasableIds.length}
                selectedCount={selectedPurchasable}
                onToggleAll={(on) => setSelected(purchasableIds, on)}
              />

              {groups.map((group) => (
                <CartGroupCard
                  key={group.key}
                  group={group}
                  selected={selected}
                  pending={pending}
                  notices={mergedNotices}
                  onToggleLine={(lineId, on) => setSelected([lineId], on)}
                  onToggleGroup={(lineIds, on) => setSelected(lineIds, on)}
                  onQuantityChange={handleQuantityChange}
                  onClamped={handleClamped}
                  onShowDetail={setDetailLineId}
                  onRemove={(lineId) =>
                    setRemoveTarget(
                      lines.find((line) => line.id === lineId) ?? null,
                    )
                  }
                />
              ))}
            </div>

            <CartSidebar
              lines={lines}
              selected={selected}
              totals={totals}
              onCheckout={onProceedToCheckout}
            />
          </div>
        )}
      </main>

      <ConfirmDialog
        open={removeTarget !== null}
        title="Xóa sản phẩm khỏi giỏ hàng?"
        description={
          removeTarget
            ? `Bạn có chắc muốn xóa "${removeTarget.productName}" khỏi giỏ hàng?`
            : ""
        }
        confirmLabel="Xóa"
        cancelLabel="Giữ lại"
        busy={removing}
        errorMessage={removeTarget ? notices[removeTarget.id] : undefined}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={handleCancelRemove}
      />

      {detailLine && (
        <CartItemDetailModal
          line={detailLine}
          onClose={() => setDetailLineId(null)}
        />
      )}
    </div>
  );
};
