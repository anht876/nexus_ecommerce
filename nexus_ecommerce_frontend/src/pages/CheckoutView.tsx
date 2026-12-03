import React, { useEffect, useMemo, useState } from "react";
import { confirmCheckout, createPaymentIntent } from "../api/checkoutApi";
import { ArrowLeft, Package } from "lucide-react";
import { HomeHeader } from "../components/HomeHeader";
import { HomeFooter } from "../components/HomeFooter";
import { CheckoutAddressForm } from "../components/checkout/CheckoutAddressForm";
import { CheckoutPaymentMethod } from "../components/checkout/CheckoutPaymentMethod";
import { CheckoutSummary } from "../components/checkout/CheckoutSummary";
import { selectedCheckoutItemIds, summarize } from "../commerce/cartMath";
import { checkoutAddressSchema } from "../utils/validationSchemas";
import {
  isPromotionError,
  promotionErrorMessage,
} from "../utils/promotionErrors";
import { collectFieldErrors } from "../utils/validationErrors";
import { getApiErrorMessage } from "../utils/apiErrorHelpers";
import { useCheckoutAddress } from "../hooks/useCheckoutAddress";
import { useCheckoutQuote } from "../hooks/useCheckoutQuote";
import { useCheckoutVouchers } from "../hooks/useCheckoutVouchers";
import {
  clearSelectedVoucher,
  getSelectedVoucherCode,
  selectVoucherCode,
} from "../store/voucherSelectionStore";
import { useCartState } from "../store/cartStore";
import type { StoredUser } from "../types/authType";
import type { ProfileTab } from "../types/appType";
import type {
  CheckoutAddressForm as AddressForm,
  CheckoutPaymentMethod as PaymentMethod,
  DirectBuyIntent,
} from "../types/checkoutType";

interface CheckoutViewProps {
  isLoggedIn: boolean;
  directBuy?: DirectBuyIntent;
  user: StoredUser | null;
  onGoToHome: () => void;
  onGoToOrder: (orderId: string) => void;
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
}

export const CheckoutView: React.FC<CheckoutViewProps> = ({
  isLoggedIn,
  directBuy,
  user,
  onGoToHome,
  onGoToOrder,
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
}) => {
  const { cart, selected } = useCartState();
  const {
    address,
    savedAddresses,
    selectedAddressId,
    addressesLoading,
    addressErrors,
    setAddressErrors,
    updateAddress,
    selectAddress,
  } = useCheckoutAddress(isLoggedIn, onGoToLogin);
  const [promotionCode, setPromotionCode] = useState(getSelectedVoucherCode);
  const selectedCartItemIds = useMemo(
    () => selectedCheckoutItemIds(cart?.lines ?? [], selected),
    [cart, selected],
  );
  const checkoutQuote = useCheckoutQuote(selectedCartItemIds, directBuy);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("PAYOS");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const totals = useMemo(
    () => summarize(cart?.lines ?? [], selected),
    [cart, selected],
  );
  const directBuyTotals = useMemo(
    () =>
      directBuy ? { ...totals, selectedQuantity: directBuy.quantity } : totals,
    [directBuy, totals],
  );
  const checkoutLineCount = directBuy ? 1 : selectedCartItemIds.length;
  const checkoutHasSelection = checkoutLineCount > 0;
  const checkoutLines = cart?.lines ?? [];
  const {
    rankedVouchers,
    selectedVoucherEstimate,
    shopNames,
    vouchersLoading,
    vouchersError,
    reloadVouchers,
  } = useCheckoutVouchers({
    cartLines: checkoutLines,
    selected,
    quoteLines: checkoutQuote.quote?.lines,
    directBuy,
    promotionCode,
  });
  const directBuyLine = checkoutQuote.quote?.lines?.[0];
  const directBuyProduct = directBuyLine?.productSnapshot;
  const directBuyProductName =
    typeof directBuyProduct?.name === "string"
      ? directBuyProduct.name
      : "Sản phẩm";
  const directBuySkuCode =
    typeof directBuyProduct?.skuCode === "string"
      ? directBuyProduct.skuCode
      : directBuy?.skuId;

  useEffect(() => {
    // Báo giá lại mỗi khi danh sách sản phẩm đã chọn đổi, vì BE tính tiền theo danh sách này.
    if (isLoggedIn && checkoutLineCount > 0) {
      void checkoutQuote.applyCode(getSelectedVoucherCode());
    }
  }, [
    isLoggedIn,
    checkoutLineCount,
    selectedCartItemIds.join(","),
    directBuy?.skuId,
    directBuy?.quantity,
  ]);

  if (!isLoggedIn) return null;

  const applyPromotionCode = (code = promotionCode) => {
    const normalizedCode = code.trim().toUpperCase();
    setPromotionCode(normalizedCode);
    selectVoucherCode(normalizedCode);
    void checkoutQuote.applyCode(normalizedCode);
  };

  const removePromotionCode = () => {
    setPromotionCode("");
    clearSelectedVoucher();
    void checkoutQuote.applyCode("");
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!checkoutHasSelection) {
      setNotice(
        "Chưa có sản phẩm nào được chọn. Quay lại giỏ hàng để chọn sản phẩm.",
      );
      return;
    }
    setSubmitting(true);
    setNotice("");
    checkoutAddressSchema
      .validate(address, { abortEarly: false })
      .then(async () => {
        setAddressErrors({});
        const quote = await checkoutQuote.ensureQuote(promotionCode);
        const confirmation = await confirmCheckout(
          quote.checkoutSessionId,
          {
            ...address,
            addressLine2: address.addressLine2 || "",
          },
          paymentMethod,
        );
        checkoutQuote.markConfirmed();
        clearSelectedVoucher();
        if (paymentMethod === "CASH_ON_DELIVERY") {
          setNotice("Đặt hàng thành công. Bạn thanh toán khi nhận hàng.");
          onGoToOrder(confirmation.orderId);
          return;
        }
        const payment = await createPaymentIntent(
          confirmation.orderId,
          paymentMethod,
        );
        const paymentUrl = payment.maskedMetadata?.paymentUrl;
        if (!paymentUrl) {
          throw new Error("Không thể mở cổng thanh toán. Vui lòng thử lại.");
        }
        window.location.assign(paymentUrl);
      })
      .catch((error: unknown) => {
        const errors = collectFieldErrors<keyof AddressForm>(error);
        setAddressErrors(errors);
        if (isPromotionError(error)) {
          // Mã bị từ chối lúc xác nhận (vd. hết lượt): hiện ngay dưới ô mã.
          void checkoutQuote.applyCode(promotionCode);
        } else if (Object.keys(errors).length === 0) {
          // Lỗi khác sau khi đã có báo giá: bỏ báo giá để lần thử sau tạo phiên mới.
          checkoutQuote.release();
        }
        setNotice(
          Object.keys(errors).length > 0
            ? "Vui lòng kiểm tra lại thông tin nhận hàng."
            : isPromotionError(error)
              ? promotionErrorMessage(error)
              : getApiErrorMessage(
                  error,
                  "Không thể xác nhận đơn hàng. Vui lòng thử lại.",
                ),
        );
      })
      .finally(() => setSubmitting(false));
  };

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

      <main className="mx-auto max-w-6xl space-y-6 px-4 pb-10 pt-8 md:px-8">
        <div>
          <button
            type="button"
            onClick={onGoToCart}
            className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại giỏ hàng
          </button>
          <h1 className="text-2xl font-extrabold text-heading">Thanh toán</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Kiểm tra thông tin nhận hàng trước khi hoàn tất đơn hàng.
          </p>
        </div>

        {notice && (
          <div
            className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary"
            role="status"
          >
            {notice}
          </div>
        )}

        <form
          className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]"
          onSubmit={handleSubmit}
        >
          <div className="space-y-6">
            {directBuy && (
              <section className="rounded-2xl border border-border bg-white p-5 shadow-xs">
                <div className="mb-4 flex items-center gap-3">
                  <span className="rounded-full bg-primary/10 p-2 text-primary">
                    <Package className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="font-extrabold text-heading">
                      Sản phẩm mua ngay
                    </h2>
                    <p className="text-xs text-text-secondary">
                      Không thay đổi sản phẩm trong giỏ hàng.
                    </p>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-4 rounded-xl bg-surface p-4 text-sm">
                  <div>
                    <p className="font-bold text-heading">
                      {directBuyProductName}
                    </p>
                    <p className="mt-1 text-xs text-text-secondary">
                      SKU: {directBuySkuCode}
                    </p>
                  </div>
                  <p className="shrink-0 font-semibold text-heading">
                    Số lượng: {directBuyLine?.quantity ?? directBuy.quantity}
                  </p>
                </div>
              </section>
            )}
            <CheckoutAddressForm
              value={address}
              savedAddresses={savedAddresses}
              selectedAddressId={selectedAddressId}
              loading={addressesLoading}
              onChange={updateAddress}
              onSelectAddress={selectAddress}
              errors={addressErrors}
            />
            <CheckoutPaymentMethod
              value={paymentMethod}
              onChange={setPaymentMethod}
            />
          </div>
          <CheckoutSummary
            totals={directBuyTotals}
            pricing={checkoutQuote.quote?.pricing}
            promotionCode={promotionCode}
            onPromotionCodeChange={(value) => {
              setPromotionCode(value);
              checkoutQuote.clearCodeError();
            }}
            onApplyCode={applyPromotionCode}
            onRemoveCode={removePromotionCode}
            applying={checkoutQuote.applying}
            codeError={checkoutQuote.codeError}
            submitting={submitting}
            disabled={!checkoutHasSelection}
            rankedVouchers={rankedVouchers}
            vouchersLoading={vouchersLoading}
            vouchersError={vouchersError}
            selectedVoucherEstimate={selectedVoucherEstimate}
            shopNames={shopNames}
            onReloadVouchers={reloadVouchers}
          />
        </form>
      </main>
      <HomeFooter />
    </div>
  );
};
